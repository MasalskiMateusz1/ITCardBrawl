package com.example.itcardbrawl.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.messaging.Message;
import org.springframework.messaging.simp.SimpMessageType;
import org.springframework.messaging.support.ChannelInterceptor;
import org.springframework.security.authorization.AuthorizationManager;
import org.springframework.security.config.annotation.web.socket.EnableWebSocketSecurity;
import org.springframework.security.messaging.access.intercept.MessageMatcherDelegatingAuthorizationManager;
import org.springframework.security.messaging.web.csrf.CsrfChannelInterceptor;

/**
 * Message-level security: only signed-in players may connect, send moves to {@code /app/**} and subscribe to their
 * own queues; nothing else reaches the broker. CONNECT must carry the CSRF token (native header
 * {@code X-XSRF-TOKEN}). The HTTP {@link SecurityConfig} already requires authentication for the {@code /api/ws}
 * handshake.
 */
@Configuration
@EnableWebSocketSecurity
public class WebSocketSecurityConfig {

	@Bean
	AuthorizationManager<Message<?>> messageAuthorizationManager(
			MessageMatcherDelegatingAuthorizationManager.Builder messages) {
		return messages
			.nullDestMatcher().authenticated()
			.simpDestMatchers("/app/**").authenticated()
			.simpSubscribeDestMatchers("/user/queue/**").authenticated()
			.simpTypeMatchers(SimpMessageType.MESSAGE, SimpMessageType.SUBSCRIBE).denyAll()
			.anyMessage().denyAll()
			.build();
	}

	// The bean name is load-bearing: @EnableWebSocketSecurity looks up "csrfChannelInterceptor" and otherwise uses
	// XorCsrfChannelInterceptor, which expects a masked token. The SPA sends the raw XSRF-TOKEN cookie value
	// (csrf().spa()), and the handshake stores the raw token, so a plain comparison is the right one.
	@Bean("csrfChannelInterceptor")
	ChannelInterceptor csrfChannelInterceptor() {
		return new CsrfChannelInterceptor();
	}

}
