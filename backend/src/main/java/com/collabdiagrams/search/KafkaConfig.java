package com.collabdiagrams.search;

import java.time.Duration;

import org.apache.kafka.clients.admin.NewTopic;
import org.apache.kafka.common.config.TopicConfig;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.kafka.config.TopicBuilder;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.util.backoff.ExponentialBackOff;

@Configuration
@Profile("kafka")
class KafkaConfig {

	static final String TOPIC = "board-edits";

	/** The most servers, or threads, that can index at the same time. */
	private static final int PARTITIONS = 6;

	@Bean
	NewTopic boardEdits(@Value("${app.search.max-message}") int maxMessage) {
		return TopicBuilder.name(TOPIC)
			.partitions(PARTITIONS)
			.config(TopicConfig.RETENTION_MS_CONFIG, String.valueOf(Duration.ofDays(7).toMillis()))
			.config(TopicConfig.MAX_MESSAGE_BYTES_CONFIG, String.valueOf(maxMessage))
			.build();
	}

	/** Tries the same edits until they are indexed. The usual handler gives up after ten tries, which would lose them. */
	@Bean
	DefaultErrorHandler keepTrying() {
		var waits = new ExponentialBackOff();
		waits.setMaxInterval(SearchFeed.LONGEST_WAIT.toMillis());
		return new DefaultErrorHandler(waits);
	}
}
