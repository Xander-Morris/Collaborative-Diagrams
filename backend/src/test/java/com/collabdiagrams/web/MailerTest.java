package com.collabdiagrams.web;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mail.MailSendException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatExceptionOfType;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;

class MailerTest {

	private final JavaMailSender sender = mock();

	@TempDir
	private Path folder;

	@Test
	void sendsThroughTheMailServer() {
		mailer("smtp.example.com", folder).send("ada@example.com", "Hello", "Hi Ada");
		var expected = new SimpleMailMessage();
		expected.setFrom("app@example.com");
		expected.setTo("ada@example.com");
		expected.setSubject("Hello");
		expected.setText("Hi Ada");
		verify(sender).send(expected);
		assertThat(folder).isEmptyDirectory();
	}

	@Test
	void withoutAMailServerSavesTheEmailInsideTheFolder() throws IOException {
		mailer("", folder).send("../ada@example.com", "Hello", "Hi Ada");
		assertThat(folder.resolve("..%2Fada%40example.com.txt")).hasContent("Hello\n\nHi Ada");
		verifyNoInteractions(sender);
	}

	@Test
	void explainsWhenAnEmailCannotBeSent() throws IOException {
		doThrow(new MailSendException("down")).when(sender).send(any(SimpleMailMessage.class));
		var notAFolder = Files.createFile(folder.resolve("file"));
		for (var mailer : new Mailer[] { mailer("smtp.example.com", folder), mailer("", notAFolder) }) {
			assertThatExceptionOfType(ApiException.class)
				.isThrownBy(() -> mailer.send("ada@example.com", "Hello", "Hi Ada"))
				.satisfies(ex -> assertThat(ex.getStatusCode().value()).isEqualTo(503));
		}
	}

	private Mailer mailer(String host, Path folder) {
		return new Mailer(sender, host, "app@example.com", folder.toString());
	}
}
