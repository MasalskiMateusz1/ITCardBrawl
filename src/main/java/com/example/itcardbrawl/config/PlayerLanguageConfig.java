package com.example.itcardbrawl.config;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import com.example.itcardbrawl.api.PlayerLanguages;

import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpHeaders;
import org.springframework.security.oauth2.client.authentication.OAuth2AuthenticationToken;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * Remembers the language of every signed-in player's API request ({@link PlayerLanguages}), so pushes they did not
 * cause can be rendered in it.
 */
@Configuration
public class PlayerLanguageConfig implements WebMvcConfigurer {

	private final PlayerLanguages languages;

	public PlayerLanguageConfig(PlayerLanguages languages) {
		this.languages = languages;
	}

	@Override
	public void addInterceptors(InterceptorRegistry registry) {
		registry.addInterceptor(new HandlerInterceptor() {
			@Override
			public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
				String acceptLanguage = request.getHeader(HttpHeaders.ACCEPT_LANGUAGE);
				if (acceptLanguage != null && request.getUserPrincipal() instanceof OAuth2AuthenticationToken user) {
					languages.resolve(PlayerAuthenticationToken.playerKey(user), acceptLanguage);
				}
				return true;
			}
		}).addPathPatterns("/api/**");
	}

}
