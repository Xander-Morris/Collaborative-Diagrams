package com.collabdiagrams.search;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.UUID;

import com.collabdiagrams.sync.SavedEdits;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

/** Takes edits from Kafka to the index. Kafka moves on only once they are in it, so a crash repeats some. */
@Component
@Profile("kafka")
class EditConsumer {

	private static final Logger logger = LoggerFactory.getLogger(EditConsumer.class);

	private final SearchIndex index;

	private final JsonMapper json;

	EditConsumer(SearchIndex index, JsonMapper json) {
		this.index = index;
		this.json = json;
	}

	@KafkaListener(topics = KafkaConfig.TOPIC)
	void receive(List<ConsumerRecord<String, String>> records) {
		var boards = new LinkedHashMap<UUID, List<SavedEdits.Edit>>();
		for (var record : records) {
			try {
				var edit = json.readValue(record.value(), SavedEdits.Edit.class);
				boards.computeIfAbsent(UUID.fromString(record.key()), _ -> new ArrayList<>()).add(edit);
			}
			catch (RuntimeException ex) {
				// Trying again wouldn't help. The index notices what is missing at the board's next edit.
				logger.error("Skipped an unreadable edit at {}-{}", record.partition(), record.offset(), ex);
			}
		}
		boards.forEach(index::add);
	}
}
