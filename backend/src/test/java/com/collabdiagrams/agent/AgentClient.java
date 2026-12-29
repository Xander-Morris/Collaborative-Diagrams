package com.collabdiagrams.agent;

import java.util.List;
import java.util.Map;

import com.collabdiagrams.TestClient;
import io.modelcontextprotocol.client.McpClient;
import io.modelcontextprotocol.client.McpSyncClient;
import io.modelcontextprotocol.client.transport.HttpClientStreamableHttpTransport;
import io.modelcontextprotocol.spec.McpSchema;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Someone's AI app, connected with their key. */
final class AgentClient implements AutoCloseable {

	private final McpSyncClient mcp;

	AgentClient(int port, TestClient person) {
		this(port, person.post("/api/me/key", null).text("key"));
	}

	AgentClient(int port, String key) {
		var transport = HttpClientStreamableHttpTransport.builder("http://localhost:" + port)
			.addHttpRequestCustomizer((request, _, _, _, _) -> request.header("Authorization", "Bearer " + key))
			.build();
		this.mcp = McpClient.sync(transport).build();
		mcp.initialize();
	}

	McpSyncClient mcp() {
		return mcp;
	}

	private McpSchema.CallToolResult call(String tool, Map<String, Object> arguments) {
		return mcp.callTool(McpSchema.CallToolRequest.builder(tool).arguments(arguments).build());
	}

	private static String text(McpSchema.CallToolResult result) {
		return ((McpSchema.TextContent) result.content().getFirst()).text();
	}

	/** Uses a tool, which has to work. */
	JsonNode use(String tool, Map<String, Object> arguments) {
		var result = call(tool, arguments);
		if (Boolean.TRUE.equals(result.isError())) {
			throw new AssertionError(text(result));
		}
		return JsonMapper.shared().readTree(text(result));
	}

	/** Uses a tool in a way that is refused, and returns the reason it is given. */
	String refused(String tool, Map<String, Object> arguments) {
		var result = call(tool, arguments);
		if (!Boolean.TRUE.equals(result.isError())) {
			throw new AssertionError("Not refused: " + text(result));
		}
		return text(result).replace("\r\n", "\n");
	}

	static Map<String, Object> shape(String id) {
		return Map.of("id", id, "label", "The " + id);
	}

	static Map<String, Object> connection(String from, String to) {
		return Map.of("from", from, "to", to, "label", "uses");
	}

	JsonNode draw(String board, List<Map<String, Object>> shapes, List<Map<String, Object>> connections) {
		return use("draw_diagram", Map.of("board", board, "shapes", shapes, "connections", connections));
	}

	@Override
	public void close() {
		mcp.closeGracefully();
	}
}
