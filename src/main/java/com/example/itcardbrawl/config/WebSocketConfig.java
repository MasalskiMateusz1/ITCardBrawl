package com.example.itcardbrawl.config;

import java.security.Principal;
import java.util.Map;

import org.springframework.context.annotation.Configuration;
import org.springframework.core.Ordered;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.messaging.simp.config.MessageBrokerRegistry;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.config.annotation.EnableWebSocketMessageBroker;
import org.springframework.web.socket.config.annotation.StompEndpointRegistry;
import org.springframework.web.socket.config.annotation.WebSocketMessageBrokerConfigurer;
import org.springframework.web.socket.server.support.DefaultHandshakeHandler;

/**
 * STOMP over a raw WebSocket at {@code /api/ws} (no SockJS, same-origin only) with the simple in-memory broker: moves
 * are sent to {@code /app/match.*}, views and errors are pushed to {@code /user/queue/match} and
 * {@code /user/queue/errors}. User destinations are keyed by the player key (see {@link PlayerAuthenticationToken}).
 */
@Configuration
@EnableWebSocketMessageBroker
public class WebSocketConfig implements WebSocketMessageBrokerConfigurer {

	public static final String ENDPOINT = "/api/ws";

	@Override
	public void registerStompEndpoints(StompEndpointRegistry registry) {
		registry.addEndpoint(ENDPOINT).setHandshakeHandler(new PlayerHandshakeHandler());
		// Ahead of the MVC mappings: the SPA fallback pattern ("/**/{last}") would otherwise claim the handshake GET
		// and answer 404 for a backend path.
		registry.setOrder(Ordered.HIGHEST_PRECEDENCE);
	}

	@Override
	public void configureMessageBroker(MessageBrokerRegistry registry) {
		registry.setApplicationDestinationPrefixes("/app");
		registry.enableSimpleBroker("/queue");
		registry.setUserDestinationPrefix("/user");
		// Pushes to one session leave through the outbound thread pool in the order they were published.
		registry.setPreservePublishOrder(true);
	}

	// The HTTP security already requires a signed-in user for /api/ws; the session's user becomes the player token.
	private static final class PlayerHandshakeHandler extends DefaultHandshakeHandler {

		@Override
		protected Principal determineUser(ServerHttpRequest request, WebSocketHandler wsHandler,
				Map<String, Object> attributes) {
			Principal user = super.determineUser(request, wsHandler, attributes);
			return user instanceof OAuth2AuthenticationToken authentication
					? new PlayerAuthenticationToken(authentication) : user;
		}

	}

}
