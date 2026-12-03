package com.example.itcardbrawl.api;

import org.springframework.http.MediaType;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class MeController {

	@GetMapping(path = "/me", produces = MediaType.APPLICATION_JSON_VALUE)
	public MeResponse me(OAuth2AuthenticationToken authentication) {
		PlayerProfile profile = PlayerProfile.from(authentication);
		return new MeResponse(authentication.getAuthorizedClientRegistrationId(), profile.displayName(),
				profile.avatarUrl());
	}

	public record MeResponse(String provider, String displayName, String avatarUrl) {
	}

}
