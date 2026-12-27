package com.collabdiagrams.ratelimit;

import com.collabdiagrams.auth.UserPrincipal;
import com.collabdiagrams.web.ApiException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpHeaders;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/** Limits API requests. Only those of people who are logged in get this far, so there is always someone to count. */
@Configuration
class RequestLimitConfig implements WebMvcConfigurer, HandlerInterceptor {

	private final RateLimitingService limits;

	RequestLimitConfig(RateLimitingService limits) {
		this.limits = limits;
	}

	@Override
	public void addInterceptors(InterceptorRegistry registry) {
		registry.addInterceptor(this).addPathPatterns("/api/**", "/mcp");
	}

	@Override
	public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler) {
		var person = (UserPrincipal) SecurityContextHolder.getContext().getAuthentication().getPrincipal();
		var wait = limits.request(person.id());
		if (wait.isPositive()) {
			// In whole seconds, rounded up.
			response.setHeader(HttpHeaders.RETRY_AFTER, String.valueOf(wait.toSeconds() + 1));
			throw ApiException.tooManyRequests("You are doing that too fast. Try again in a moment");
		}
		return true;
	}
}
