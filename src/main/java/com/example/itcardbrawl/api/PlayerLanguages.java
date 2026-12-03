package com.example.itcardbrawl.api;

import java.security.Principal;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import com.example.itcardbrawl.config.PlayerAuthenticationToken;
import com.example.itcardbrawl.game.Language;

import org.springframework.context.event.EventListener;
import org.springframework.http.HttpHeaders;
import org.springframework.messaging.simp.stomp.StompHeaderAccessor;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.messaging.SessionConnectEvent;

/**
 * Each player's most recent language: the {@code Accept-Language} of their latest REST request, STOMP SEND or STOMP
 * CONNECT that carried one. A push the player did not cause (the other player's move, the deadline sweep, a guest
 * joining their invite) is rendered in it; Polish (the API default, as in {@code LocaleConfig}) while nothing is known.
 * In memory only, like the matches.
 */
@Component
public class PlayerLanguages {

	private static final Language DEFAULT_LANGUAGE = Language.PL;

	private final Map<String, Language> languages = new ConcurrentHashMap<>();

	/** The player's most recent language, or Polish when none is known. */
	public Language of(String playerKey) {
		return languages.getOrDefault(playerKey, DEFAULT_LANGUAGE);
	}

	/**
	 * The language a request asks for, remembered as the player's most recent one; the remembered language when the
	 * request carries no {@code Accept-Language}.
	 */
	public Language resolve(String playerKey, String acceptLanguage) {
		if (acceptLanguage == null || acceptLanguage.isBlank()) {
			return of(playerKey);
		}
		Language language = MatchMessageController.language(acceptLanguage);
		languages.put(playerKey, language);
		return language;
	}

	/** A STOMP CONNECT frame with an {@code Accept-Language} native header sets the player's language too. */
	@EventListener
	public void connected(SessionConnectEvent event) {
		Principal user = event.getUser();
		String acceptLanguage = StompHeaderAccessor.wrap(event.getMessage())
			.getFirstNativeHeader(HttpHeaders.ACCEPT_LANGUAGE);
		if (user instanceof OAuth2AuthenticationToken authentication && acceptLanguage != null) {
			resolve(PlayerAuthenticationToken.playerKey(authentication), acceptLanguage);
		}
	}

}
