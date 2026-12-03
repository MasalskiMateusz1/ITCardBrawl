package com.example.itcardbrawl.api;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.oauth2Login;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import com.example.itcardbrawl.config.PlayerAuthenticationToken;
import com.example.itcardbrawl.game.Language;
import com.example.itcardbrawl.game.MatchOutcome;
import com.example.itcardbrawl.game.MatchService;

import com.jayway.jsonpath.DocumentContext;
import com.jayway.jsonpath.JsonPath;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpHeaders;
import org.springframework.messaging.Message;
import org.springframework.messaging.MessageHandler;
import org.springframework.messaging.MessagingException;
import org.springframework.messaging.simp.SimpMessageHeaderAccessor;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.simp.stomp.StompCommand;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.messaging.support.AbstractSubscribableChannel;
import org.springframework.messaging.support.MessageBuilder;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.authority.AuthorityUtils;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.client.registration.ClientRegistrationRepository;
import org.springframework.security.oauth2.core.user.DefaultOAuth2User;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.DefaultCsrfToken;
import org.springframework.security.web.csrf.InvalidCsrfTokenException;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.util.MimeTypeUtils;
import org.springframework.web.socket.messaging.SessionConnectedEvent;

/**
 * STOMP at the channel level: frames go into {@code clientInboundChannel} (through the real security, CSRF and
 * {@code @MessageMapping} path) and whatever the server sends back is captured from {@code clientOutboundChannel}.
 * No server port: a "session" is a session id, a user and the attributes the handshake would have stored.
 */
@SpringBootTest
@AutoConfigureMockMvc
class MatchMessagingTests {

	private static final Duration RECEIVE_TIMEOUT = Duration.ofSeconds(5);

	private static final Duration SILENCE = Duration.ofMillis(500);

	@Autowired
	@Qualifier("clientInboundChannel")
	private AbstractSubscribableChannel inbound;

	@Autowired
	@Qualifier("clientOutboundChannel")
	private AbstractSubscribableChannel outbound;

	@Autowired
	private ApplicationEventPublisher events;

	@Autowired
	private MatchService matchService;

	@Autowired
	private MockMvc mockMvc;

	@Autowired
	private ClientRegistrationRepository clientRegistrations;

	private final BlockingQueue<Message<?>> sent = new LinkedBlockingQueue<>();

	private final MessageHandler capture = sent::add;

	@BeforeEach
	void captureOutbound() {
		outbound.subscribe(capture);
	}

	@AfterEach
	void stopCapturing() {
		outbound.unsubscribe(capture);
	}

	// --- Handshake over HTTP ---

	@Test
	void unauthenticatedHandshakeReturns401() throws Exception {
		mockMvc.perform(get("/api/ws")).andExpect(status().isUnauthorized());
	}

	@Test
	void authenticatedHandshakeReachesTheWebSocketHandlerNotTheSpaFallback() throws Exception {
		// Without the Upgrade header the WebSocket handler answers 400; the SPA fallback would answer 404.
		mockMvc.perform(get("/api/ws").with(oauth2Login().clientRegistration(
				clientRegistrations.findByRegistrationId("github"))))
			.andExpect(status().isBadRequest());
	}

	// --- CONNECT and CSRF ---

	@Test
	void connectWithoutCsrfHeaderIsRejected() {
		Client client = new Client();

		assertThatThrownBy(() -> client.connect(null))
			.as("CONNECT bez naglowka X-XSRF-TOKEN jest odrzucany")
			.isInstanceOf(MessagingException.class)
			.hasRootCauseInstanceOf(InvalidCsrfTokenException.class);
	}

	@Test
	void connectWithWrongCsrfTokenIsRejected() {
		Client client = new Client();

		assertThatThrownBy(() -> client.connect("not-the-token"))
			.isInstanceOf(MessagingException.class)
			.hasRootCauseInstanceOf(InvalidCsrfTokenException.class);
	}

	@Test
	void connectWithRawCsrfTokenIsAccepted() throws Exception {
		Client client = new Client();

		assertThatCode(() -> client.connect(client.csrfToken)).doesNotThrowAnyException();
		Message<?> ack = client.next(SimpMessageType.CONNECT_ACK, null);
		assertThat(ack).as("serwer potwierdza CONNECT").isNotNull();
	}

	// --- Subscriptions ---

	@Test
	void subscribingToNonUserDestinationIsDenied() throws Exception {
		Client client = connected();

		assertThatThrownBy(() -> client.subscribe("/queue/anything"))
			.isInstanceOf(MessagingException.class)
			.hasRootCauseInstanceOf(AccessDeniedException.class);
	}

	@Test
	void subscribingToAnotherPlayersUserDestinationIsDenied() throws Exception {
		Client client = connected();

		assertThatThrownBy(() -> client.subscribe("/user/github:someone-else/queue/match"))
			.isInstanceOf(MessagingException.class)
			.hasRootCauseInstanceOf(AccessDeniedException.class);
	}

	@Test
	void sendingStraightToTheBrokerIsDenied() throws Exception {
		Client client = connected();

		assertThatThrownBy(() -> client.send("/queue/match", "{}", null))
			.isInstanceOf(MessagingException.class)
			.hasRootCauseInstanceOf(AccessDeniedException.class);
	}

	// --- Moves ---

	@Test
	void endTurnIsPushedToTheMoverWithTheirRequestId() throws Exception {
		Client client = connected();
		client.subscribe("/user/queue/match");
		MatchOutcome started = matchService.start(client.playerKey, "developers");
		String requestId = UUID.randomUUID().toString();

		client.send("/app/match.end-turn", endTurn(started, started.match().turnNumber(), requestId), "en");

		DocumentContext push = client.payload("/user/queue/match");
		assertThat((String) push.read("$.requestId")).as("push niesie requestId ruchu").isEqualTo(requestId);
		assertThat((String) push.read("$.view.matchId")).isEqualTo(started.match().id().toString());
		assertThat((Integer) push.read("$.view.turn.number")).isGreaterThan(started.match().turnNumber());
		List<String> log = push.read("$.view.log[*].text");
		assertThat(log).as("widok w jezyku z naglowka Accept-Language ramki SEND").contains("You end your turn");
	}

	@Test
	void staleTurnIsReportedToTheSenderOnly() throws Exception {
		Client mover = connected();
		mover.subscribe("/user/queue/match");
		mover.subscribe("/user/queue/errors");
		Client other = connected();
		other.subscribe("/user/queue/match");
		other.subscribe("/user/queue/errors");
		MatchOutcome started = matchService.start(mover.playerKey, "developers");
		String requestId = UUID.randomUUID().toString();

		mover.send("/app/match.end-turn", endTurn(started, started.match().turnNumber() + 1, requestId), null);

		DocumentContext error = mover.payload("/user/queue/errors");
		assertThat((String) error.read("$.requestId")).isEqualTo(requestId);
		assertThat((String) error.read("$.code")).as("nieaktualna tura daje STALE").isEqualTo(MatchError.STALE);
		assertThat(mover.nextWithin(SimpMessageType.MESSAGE, "/user/queue/match", SILENCE))
			.as("odrzucony ruch nie wysyla widoku").isNull();
		assertThat(other.nextWithin(SimpMessageType.MESSAGE, null, SILENCE))
			.as("blad trafia tylko do nadawcy").isNull();
	}

	@Test
	void illegalMoveIsRejected() throws Exception {
		Client client = connected();
		client.subscribe("/user/queue/errors");
		MatchOutcome started = matchService.start(client.playerKey, "developers");

		client.send("/app/match.attack", "{\"matchId\":\"" + started.match().id() + "\",\"requestId\":\"r1\","
				+ "\"turn\":" + started.match().turnNumber() + ",\"attackerId\":999999}", null);

		DocumentContext error = client.payload("/user/queue/errors");
		assertThat((String) error.read("$.code")).isEqualTo(MatchError.REJECTED);
		assertThat((String) error.read("$.requestId")).isEqualTo("r1");
	}

	@Test
	void moveWithoutMatchIsNotFound() throws Exception {
		Client client = connected();
		client.subscribe("/user/queue/errors");

		client.send("/app/match.end-turn", "{\"matchId\":\"" + UUID.randomUUID() + "\",\"requestId\":\"r2\",\"turn\":1}",
				null);

		DocumentContext error = client.payload("/user/queue/errors");
		assertThat((String) error.read("$.code")).isEqualTo(MatchError.NOT_FOUND);
	}

	@Test
	void acceptLanguageHeaderPicksTheViewLanguage() {
		assertThat(MatchMessageController.language("en-US,en;q=0.9")).isEqualTo(Language.EN);
		assertThat(MatchMessageController.language("pl")).isEqualTo(Language.PL);
		assertThat(MatchMessageController.language("de")).isEqualTo(Language.PL);
		assertThat(MatchMessageController.language(null)).isEqualTo(Language.PL);
		assertThat(MatchMessageController.language(";;;")).isEqualTo(Language.PL);
	}

	private static String endTurn(MatchOutcome started, int turn, String requestId) {
		return "{\"matchId\":\"" + started.match().id() + "\",\"requestId\":\"" + requestId + "\",\"turn\":" + turn
				+ "}";
	}

	private Client connected() throws Exception {
		Client client = new Client();
		client.connect(client.csrfToken);
		assertThat(client.next(SimpMessageType.CONNECT_ACK, null)).isNotNull();
		return client;
	}

	/** One STOMP session of a fresh player, as the handshake would have set it up. */
	private final class Client {

		final String sessionId = UUID.randomUUID().toString();

		final String csrfToken = UUID.randomUUID().toString();

		final PlayerAuthenticationToken user;

		final String playerKey;

		final Map<String, Object> sessionAttributes = new ConcurrentHashMap<>();

		private int subscriptions;

		Client() {
			String name = "player-" + UUID.randomUUID();
			DefaultOAuth2User principal = new DefaultOAuth2User(AuthorityUtils.createAuthorityList("OAUTH2_USER"),
					Map.of("sub", name), "sub");
			user = new PlayerAuthenticationToken(
					new OAuth2AuthenticationToken(principal, principal.getAuthorities(), "github"));
			playerKey = "github:" + name;
			// What CsrfTokenHandshakeInterceptor copies from the handshake request: the raw (unmasked) token.
			sessionAttributes.put(CsrfToken.class.getName(), new DefaultCsrfToken("X-XSRF-TOKEN", "_csrf", csrfToken));
		}

		void connect(String xsrfHeader) {
			StompHeaderAccessor accessor = accessor(StompCommand.CONNECT);
			if (xsrfHeader != null) {
				accessor.setNativeHeader("X-XSRF-TOKEN", xsrfHeader);
			}
			Message<byte[]> message = MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders());
			inbound.send(message);
			// Over a real socket StompSubProtocolHandler announces the session to the user registry.
			events.publishEvent(new SessionConnectedEvent(this, message, user));
		}

		void subscribe(String destination) {
			StompHeaderAccessor accessor = accessor(StompCommand.SUBSCRIBE);
			accessor.setDestination(destination);
			accessor.setSubscriptionId("sub-" + subscriptions++);
			inbound.send(MessageBuilder.createMessage(new byte[0], accessor.getMessageHeaders()));
		}

		void send(String destination, String json, String acceptLanguage) {
			StompHeaderAccessor accessor = accessor(StompCommand.SEND);
			accessor.setDestination(destination);
			accessor.setContentType(MimeTypeUtils.APPLICATION_JSON);
			if (acceptLanguage != null) {
				accessor.setNativeHeader(HttpHeaders.ACCEPT_LANGUAGE, acceptLanguage);
			}
			inbound.send(MessageBuilder.createMessage(json.getBytes(StandardCharsets.UTF_8),
					accessor.getMessageHeaders()));
		}

		DocumentContext payload(String destination) throws InterruptedException {
			Message<?> message = next(SimpMessageType.MESSAGE, destination);
			assertThat(message).as("wiadomosc na " + destination).isNotNull();
			return JsonPath.parse(new String((byte[]) message.getPayload(), StandardCharsets.UTF_8));
		}

		Message<?> next(SimpMessageType type, String destination) throws InterruptedException {
			return nextWithin(type, destination, RECEIVE_TIMEOUT);
		}

		// The next message for this session of the given type (and destination, when given); null on timeout.
		// Messages for other sessions are put back for their own clients.
		Message<?> nextWithin(SimpMessageType type, String destination, Duration timeout) throws InterruptedException {
			long deadline = System.nanoTime() + timeout.toNanos();
			while (true) {
				for (Message<?> message : sent) {
					if (matches(message, type, destination) && sent.remove(message)) {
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

		// A user-destination message carries the resolved session destination ("/queue/match-user<session>"); the
		// destination the client subscribed to ("/user/queue/match") travels as a native header, which
		// StompSubProtocolHandler writes into the frame.
		private boolean matches(Message<?> message, SimpMessageType type, String destination) {
			SimpMessageHeaderAccessor headers = SimpMessageHeaderAccessor.wrap(message);
			return sessionId.equals(headers.getSessionId()) && type == headers.getMessageType()
					&& (destination == null || destination.equals(
							headers.getFirstNativeHeader(SimpMessageHeaderAccessor.ORIGINAL_DESTINATION)));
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

}
