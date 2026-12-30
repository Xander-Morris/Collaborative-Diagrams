package com.collabdiagrams.sync;

import java.io.IOException;
import java.net.Socket;
import java.nio.charset.StandardCharsets;

import com.collabdiagrams.IntegrationTest;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class CompressionTest extends IntegrationTest {

	/** Java's own client never offers compression, so this asks the way a browser does. */
	@Test
	void compressionIsNotUsedEvenWhenOffered() throws IOException {
		try (var socket = new Socket("localhost", port)) {
			socket.setSoTimeout(10_000);
			socket.getOutputStream().write("""
					GET /ws HTTP/1.1
					Host: localhost:%d
					Connection: Upgrade
					Upgrade: websocket
					Sec-WebSocket-Version: 13
					Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==
					Sec-WebSocket-Extensions: permessage-deflate; client_max_window_bits

					""".formatted(port).replace("\n", "\r\n").getBytes(StandardCharsets.US_ASCII));
			var answer = new StringBuilder();
			while (answer.indexOf("\r\n\r\n") < 0) {
				answer.append((char) socket.getInputStream().read());
			}
			assertThat(answer.toString()).startsWith("HTTP/1.1 101").doesNotContainIgnoringCase("Sec-WebSocket-Extensions");
		}
	}
}
