package com.collabdiagrams.sync;

import java.util.Collections;
import java.util.Enumeration;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.web.socket.WebSocketHttpHeaders;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;
import org.springframework.web.socket.server.HandshakeHandler;
import org.springframework.web.socket.server.standard.ServletServerContainerFactoryBean;
import org.springframework.web.socket.server.support.DefaultHandshakeHandler;

@Configuration
@EnableWebSocket
class WebSocketConfig implements WebSocketConfigurer {

	private final SyncHandler handler;

	private final String[] allowedOrigins;

	WebSocketConfig(SyncHandler handler, @Value("${app.allowed-origins}") String[] allowedOrigins) {
		this.handler = handler;
		this.allowedOrigins = allowedOrigins;
	}

	@Override
	public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
		registry.addHandler(handler, "/ws")
			.setAllowedOrigins(allowedOrigins)
			.setHandshakeHandler(withoutCompression());
	}

	/**
	 * Browsers offer to compress messages. That would be done again for each person an edit goes to, and edits are too
	 * small to gain much from it. Tomcat accepts whenever it is offered, so the offer is hidden from it. See
	 * docs/Performance.md.
	 */
	private static HandshakeHandler withoutCompression() {
		var standard = new DefaultHandshakeHandler();
		return (request, response, handler, attributes) -> standard.doHandshake(
				new ServletServerHttpRequest(new WithoutExtensions(((ServletServerHttpRequest) request).getServletRequest())),
				response, handler, attributes);
	}

	private static final class WithoutExtensions extends HttpServletRequestWrapper {

		WithoutExtensions(HttpServletRequest request) {
			super(request);
		}

		@Override
		public Enumeration<String> getHeaders(String name) {
			return name.equalsIgnoreCase(WebSocketHttpHeaders.SEC_WEBSOCKET_EXTENSIONS) ? Collections.emptyEnumeration()
					: super.getHeaders(name);
		}
	}

	@Bean
	ServletServerContainerFactoryBean webSocketContainer() {
		var container = new ServletServerContainerFactoryBean();
		container.setMaxTextMessageBufferSize(512 * 1024);
		// Clients ping every 25 seconds, so a longer silence means the connection is dead.
		container.setMaxSessionIdleTimeout(60_000L);
		return container;
	}
}
