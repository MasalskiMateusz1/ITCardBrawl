package com.example.itcardbrawl.api;

import java.util.Map;

import com.example.itcardbrawl.config.PlayerAuthenticationToken;
import com.example.itcardbrawl.game.Participant;

import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.security.oauth2.core.user.OAuth2User;

/**
 * A player's public name and avatar, as the provider reports them. {@code avatarUrl} may be {@code null}; so may
 * {@code displayName} for a player whose profile is not known.
 */
public record PlayerProfile(String displayName, String avatarUrl) {

	/** The signed-in player's profile: the provider's display name (or login, or e-mail) and picture. */
	public static PlayerProfile from(OAuth2AuthenticationToken authentication) {
		OAuth2User user = authentication.getPrincipal();
		Map<String, Object> attributes = user.getAttributes();
		return switch (authentication.getAuthorizedClientRegistrationId()) {
			case "github" -> new PlayerProfile(firstNonBlank(attributes, user.getName(), "name", "login"),
					stringAttribute(attributes, "avatar_url"));
			case "google" -> new PlayerProfile(firstNonBlank(attributes, user.getName(), "name", "given_name", "email"),
					stringAttribute(attributes, "picture"));
			default -> new PlayerProfile(user.getName(), null);
		};
	}

	/** The signed-in player as a match participant, with their profile. */
	public static Participant.Human participant(OAuth2AuthenticationToken authentication) {
		PlayerProfile profile = from(authentication);
		return new Participant.Human(PlayerAuthenticationToken.playerKey(authentication), profile.displayName(),
				profile.avatarUrl());
	}

	/** The profile of a match participant: {@code null} for the computer. */
	public static PlayerProfile of(Participant participant) {
		return participant instanceof Participant.Human human
				? new PlayerProfile(human.displayName(), human.avatarUrl()) : null;
	}

	private static String firstNonBlank(Map<String, Object> attributes, String fallback, String... keys) {
		for (String key : keys) {
			String value = stringAttribute(attributes, key);
			if (value != null && !value.isBlank()) {
				return value;
			}
		}
		return fallback;
	}

	private static String stringAttribute(Map<String, Object> attributes, String key) {
		Object value = attributes.get(key);
		return value != null ? value.toString() : null;
	}

}
