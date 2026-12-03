package com.example.itcardbrawl.config;

import java.io.Serial;
import java.security.Principal;

import org.springframework.messaging.simp.user.DestinationUserNameProvider;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;

/**
 * The signed-in player on a WebSocket session. It stays an {@link org.springframework.security.core.Authentication}
 * (so Spring Security's channel interceptors see an authenticated user), and it addresses user destinations
 * ({@code /user/{name}/queue/...}) by the player key instead of the bare provider id, which is not unique across
 * providers.
 */
public class PlayerAuthenticationToken extends OAuth2AuthenticationToken implements DestinationUserNameProvider {

	@Serial
	private static final long serialVersionUID = 1L;

	public PlayerAuthenticationToken(OAuth2AuthenticationToken source) {
		super(source.getPrincipal(), source.getAuthorities(), source.getAuthorizedClientRegistrationId());
		setDetails(source.getDetails());
	}

	@Override
	public String getDestinationUserName() {
		return playerKey(this);
	}

	/** The registration + principal name uniquely identify the player across providers. */
	public static String playerKey(OAuth2AuthenticationToken authentication) {
		return authentication.getAuthorizedClientRegistrationId() + ":" + authentication.getName();
	}

	/**
	 * The player key of a messaging principal: the handshake always installs a {@link PlayerAuthenticationToken}, but
	 * any {@link OAuth2AuthenticationToken} resolves the same way.
	 *
	 * @throws IllegalStateException when the principal is not a signed-in player
	 */
	public static String playerKey(Principal principal) {
		if (principal instanceof OAuth2AuthenticationToken authentication) {
			return playerKey(authentication);
		}
		throw new IllegalStateException("Sesja nie należy do zalogowanego gracza");
	}

}
