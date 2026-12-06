package com.example.itcardbrawl.api;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import com.example.itcardbrawl.config.PlayerAuthenticationToken;

import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;

import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpHeaders;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageHandler;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.broker.SimpleBrokerMessageHandler;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.AbstractSubscribableChannel;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.DefaultCsrfToken;
import org.springframework.util.MimeTypeUtils;
import org.springframework.web.socket.messaging.SessionConnectedEvent;

/**
 * One STOMP session at the channel level, as the handshake would have set it up: frames go into
 * {@code clientInboundChannel} (through the real security, CSRF and {@code @MessageMapping} path) and whatever the
 * server sends to this session is captured from {@code clientOutboundChannel}. No server port: a session is a session
 * id, a user and the attributes the handshake would have stored. Several clients may share one player key (two tabs);
 * each keeps only the messages of its own session. {@link #close()} stops capturing.
 */
final class ChannelStompClient implements AutoCloseable {

	static final Duration RECEIVE_TIMEOUT = Duration.ofSeconds(5);

	static final Duration SILENCE = Duration.ofMillis(500);

	private final AbstractSubscribableChannel inbound;

	private final AbstractSubscribableChannel outbound;

	private final ApplicationEventPublisher events;

	private final String sessionId = UUID.randomUUID().toString();

	private final String csrfToken = UUID.randomUUID().toString();

	private final Map<String, Object> sessionAttributes = new ConcurrentHashMap<>();

	private final BlockingQueue<Message<?>> received = new LinkedBlockingQueue<>();

	private final MessageHandler capture = this::captureOwn;

	private PlayerAuthenticationToken user;

	private int subscriptions;

	ChannelStompClient(AbstractSubscribableChannel inbound, AbstractSubscribableChannel outbound,
			ApplicationEventPublisher events) {
		this.inbound = inbound;
		this.outbound = outbound;
		this.events = events;
		// What CsrfTokenHandshakeInterceptor copies from the handshake request: the raw (unmasked) token.
		sessionAttributes.put(CsrfToken.class.getName(), new DefaultCsrfToken("X-XSRF-TOKEN", "_csrf", csrfToken));
		outbound.subscribe(capture);
	}

	/** The raw CSRF token of this session, as the handshake stored it. */
	String csrfToken() {
		return csrfToken;
	}

	/** The signed-in player of this session; set by {@link #identify} or {@code connect}. */
	PlayerAuthenticationToken user() {
		return user;
	}

	/** {@code "<registrationId>:<principalName>"}, the key user destinations and the match store use. */
	String playerKey() {
		return PlayerAuthenticationToken.playerKey(user);
	}

	/** Sets the player of this session without sending anything. */
	ChannelStompClient identify(String registrationId, String principalName, String displayName) {
		DefaultOAuth2User principal = new DefaultOAuth2User(AuthorityUtils.createAuthorityList("OAUTH2_USER"),
				Map.of("sub", principalName, "name", displayName), "sub");
		user = new PlayerAuthenticationToken(
				new OAuth2AuthenticationToken(principal, principal.getAuthorities(), registrationId));
		return this;
	}

	/** CONNECT with the session's CSRF token, then waits for the server's acknowledgement. */
	ChannelStompClient connect(String registrationId, String principalName, String displayName)
			throws InterruptedException {
		connect(registrationId, principalName, displayName, csrfToken);
		assertThat(next(SimpMessageType.CONNECT_ACK, null)).as("serwer potwierdza CONNECT").isNotNull();
		return this;
	}

	/**
	 * Sends a CONNECT frame with the given {@code X-XSRF-TOKEN} header (none when {@code null}) and does not wait for
	 * the acknowledgement. A rejected frame throws from here: the channel interceptors run on the sending thread.
	 */
	void connect(String registrationId, String principalName, String displayName, String xsrfHeader) {
		connect(registrationId, principalName, displayName, xsrfHeader, null);
	}

	/**
	 * CONNECT with the session's CSRF token and a {@code heart-beat:<cx>,<cy>} header, then returns the server's
	 * acknowledgement (or {@code null} when none arrives).
	 */
	Message<?> connectWithHeartbeat(String registrationId, String principalName, String displayName,
			long[] heartbeat) throws InterruptedException {
		connect(registrationId, principalName, displayName, csrfToken, heartbeat);
		return next(SimpMessageType.CONNECT_ACK, null);
	}

	private void connect(String registrationId, String principalName, String displayName, String xsrfHeader,
			long[] heartbeat) {
		identify(registrationId, principalName, displayName);
		StompHeaderAccessor accessor = accessor(StompCommand.CONNECT);
		if (xsrfHeader != null) {
			accessor.setNativeHeader("X-XSRF-TOKEN", xsrfHeader);
		}
		if (heartbeat != null) {
			accessor.setHeartbeat(heartbeat[0], heartbeat[1]);
			// StompSubProtocolHandler copies a CONNECT's heart-beat header into this header for the broker.
			accessor.setHeader(SimpMessageHeaderAccessor.HEART_BEAT_HEADER, accessor.getHeartbeat());
		}
		Message<byte[]> message = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
		inbound.send(message);
		// Over a real socket StompSubProtocolHandler announces the session to the user registry.
		events.publishEvent(new SessionConnectedEvent(this, message, user));
	}

	/**
	 * A client heartbeat, as StompSubProtocolHandler turns a bare end-of-line frame into one: a HEARTBEAT message with
	 * the session's id, user and attributes, and no destination.
	 */
	void heartbeat() {
		StompHeaderAccessor accessor = StompHeaderAccessor.createForHeartbeat();
		accessor.setSessionId(sessionId);
		accessor.setUser(user);
		accessor.setSessionAttributes(sessionAttributes);
		accessor.setLeaveMutable(true);
		inbound.send(MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders()));
	}

	void subscribe(String destination) {
		StompHeaderAccessor accessor = accessor(StompCommand.SUBSCRIBE);
		accessor.setDestination(destination);
		accessor.setSubscriptionId("sub-" + subscriptions++);
		inbound.send(MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders()));
	}

	/**
	 * Waits until the broker holds this session's subscription to the user destination {@code userDestination}
	 * (e.g. {@code /user/queue/match}). SUBSCRIBE frames are handled on the inbound channel's thread pool, so a push
	 * published right after {@link #subscribe} (e.g. by the deadline sweep, which runs on the test thread) could
	 * otherwise find no subscriber and be dropped.
	 */
	void awaitSubscribed(SimpleBrokerMessageHandler broker, String userDestination) throws InterruptedException {
		// DefaultUserDestinationResolver: a session's /user/queue/x subscription is /queue/x-user<sessionId>.
		SimpMessageHeaderAccessor accessor = SimpMessageHeaderAccessor.create(SimpMessageType.MESSAGE);
		accessor.setDestination(userDestination.substring("/user".length()) + "-user" + sessionId);
		Message<byte[]> probe = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
		long deadline = System.nanoTime() + RECEIVE_TIMEOUT.toNanos();
		while (broker.getSubscriptionRegistry().findSubscriptions(probe).isEmpty()) {
			assertThat(System.nanoTime() < deadline).as("subskrypcja " + userDestination + " zarejestrowana").isTrue();
			TimeUnit.MILLISECONDS.sleep(5);
		}
	}

	/** A SEND frame with a JSON body and, when not {@code null}, an {@code Accept-Language} header. */
	void send(String destination, String json, String language) {
		StompHeaderAccessor accessor = accessor(StompCommand.SEND);
		accessor.setDestination(destination);
		accessor.setContentType(MimeTypeUtils.APPLICATION_JSON);
		if (language != null) {
			accessor.setNativeHeader(HttpHeaders.ACCEPT_LANGUAGE, language);
		}
		inbound.send(MessageBuilder.createMessage(json.getBytes(StandardCharsets.UTF_8),
				accessor.getMessageHeaders()));
	}

	/** The next message on the destination, parsed; fails when none arrives within {@link #RECEIVE_TIMEOUT}. */
	DocumentContext payload(String destination) throws InterruptedException {
		Message<?> message = next(SimpMessageType.MESSAGE, destination);
		assertThat(message).as("wiadomosc na " + destination).isNotNull();
		return parse(message);
	}

	/** Every message on the destination received so far, parsed, in order; they count as read. */
	List<DocumentContext> payloads(String destination) {
		List<DocumentContext> payloads = new ArrayList<>();
		for (Message<?> message : received) {
			if (matches(message, SimpMessageType.MESSAGE, destination) && received.remove(message)) {
				payloads.add(parse(message));
			}
		}
		return payloads;
	}

	/** True when no message arrives on the destination (any destination when {@code null}) within {@link #SILENCE}. */
	boolean nothingReceived(String destination) throws InterruptedException {
		return next(SimpMessageType.MESSAGE, destination, SILENCE) == null;
	}

	Message<?> next(SimpMessageType type, String destination) throws InterruptedException {
		return next(type, destination, RECEIVE_TIMEOUT);
	}

	/**
	 * The next message of the given type (and destination, when given); {@code null} on timeout. Other messages stay
	 * queued for later calls.
	 */
	Message<?> next(SimpMessageType type, String destination, Duration timeout) throws InterruptedException {
		long deadline = System.nanoTime() + timeout.toNanos();
		while (true) {
			for (Message<?> message : received) {
				if (matches(message, type, destination) && received.remove(message)) {
					return message;
				}
			}
			long left = deadline - System.nanoTime();
			if (left <= 0) {
				return null;
			}
			TimeUnit.MILLISECONDS.sleep(Math.min(20, TimeUnit.NANOSECONDS.toMillis(left) + 1));
		}
	}

	@Override
	public void close() {
		outbound.unsubscribe(capture);
	}

	private void captureOwn(Message<?> message) {
		if (sessionId.equals(SimpMessageHeaderAccessor.getSessionId(message.getHeaders()))) {
			received.add(message);
		}
	}

	// A user-destination message carries the resolved session destination ("/queue/match-user<session>"); the
	// destination the client subscribed to ("/user/queue/match") travels as a native header, which
	// StompSubProtocolHandler writes into the frame.
	private static boolean matches(Message<?> message, SimpMessageType type, String destination) {
		SimpMessageHeaderAccessor headers = SimpMessageHeaderAccessor.wrap(message);
		return type == headers.getMessageType() && (destination == null || destination.equals(
				headers.getFirstNativeHeader(SimpMessageHeaderAccessor.ORIGINAL_DESTINATION)));
	}

	private static DocumentContext parse(Message<?> message) {
		return JsonPath.parse(new String((byte[]) message.getPayload(), StandardCharsets.UTF_8));
	}

	private StompHeaderAccessor accessor(StompCommand command) {
		StompHeaderAccessor accessor = StompHeaderAccessor.create(command);
		accessor.setSessionId(sessionId);
		accessor.setUser(user);
		accessor.setSessionAttributes(sessionAttributes);
		accessor.setLeaveMutable(true);
		return accessor;
	}

}
