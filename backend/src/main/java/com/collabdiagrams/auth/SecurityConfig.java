package com.collabdiagrams.auth;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.crypto.factory.PasswordEncoderFactories;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.HttpStatusEntryPoint;
import org.springframework.security.web.authentication.logout.HttpStatusReturningLogoutSuccessHandler;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextRepository;

@Configuration(proxyBeanMethods = false)
class SecurityConfig {

	@Bean
	SecurityContextRepository securityContextRepository() {
		return new HttpSessionSecurityContextRepository();
	}

	@Bean
	PasswordEncoder passwordEncoder() {
		return PasswordEncoderFactories.createDelegatingPasswordEncoder();
	}

	@Bean
	SecurityFilterChain apiSecurity(HttpSecurity http, SecurityContextRepository contexts) throws Exception {
		return http
			.authorizeHttpRequests(requests -> requests
				.requestMatchers("/api/auth/signup", "/api/auth/verify", "/api/auth/login", "/api/auth/reset",
						"/api/auth/reset/verify").permitAll()
				.requestMatchers("/api/**").authenticated()
				// The frontend's own files, health checks, and /ws, where connections authenticate with a ticket in
				// their first message.
				.anyRequest().permitAll())
			.securityContext(context -> context.securityContextRepository(contexts))
			// Readable XSRF-TOKEN cookie, echoed by the client in the X-XSRF-TOKEN header.
			.csrf(csrf -> csrf.spa())
			.requestCache(cache -> cache.disable())
			.formLogin(form -> form.disable())
			.httpBasic(basic -> basic.disable())
			.logout(logout -> logout.logoutUrl("/api/auth/logout")
				.deleteCookies("SESSION")
				.logoutSuccessHandler(new HttpStatusReturningLogoutSuccessHandler(HttpStatus.NO_CONTENT)))
			.exceptionHandling(errors -> errors
				.authenticationEntryPoint(new HttpStatusEntryPoint(HttpStatus.UNAUTHORIZED)))
			.build();
	}
}
