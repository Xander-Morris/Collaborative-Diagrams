package com.collabdiagrams.web;

import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.stereotype.Component;

/** Sends email, or without a mail server (as in development) writes it to a folder and the log instead. */
@Component
public class Mailer {

	private static final Logger log = LoggerFactory.getLogger(Mailer.class);

	private final JavaMailSender sender;

	private final String host;

	private final String from;

	private final Path folder;

	Mailer(JavaMailSender sender, @Value("${spring.mail.host}") String host, @Value("${app.mail.from}") String from,
			@Value("${app.mail.folder}") String folder) {
		this.sender = sender;
		this.host = host;
		this.from = from;
		// Spring would look for a relative Path inside the web app, and fails on one that starts with "..".
		this.folder = Path.of(folder);
	}

	public void send(String to, String subject, String text) {
		try {
			if (host.isBlank()) {
				write(to, subject, text);
				return;
			}
			var message = new SimpleMailMessage();
			message.setFrom(from);
			message.setTo(to);
			message.setSubject(subject);
			message.setText(text);
			sender.send(message);
		}
		catch (MailException | IOException ex) {
			log.error("Could not send an email", ex);
			throw ApiException.unavailable("We couldn't send the email. Try again in a few minutes");
		}
	}

	/** Each address has one file, holding its latest email. */
	private void write(String to, String subject, String text) throws IOException {
		Files.createDirectories(folder);
		// Encoded because an address may contain slashes.
		var file = folder.resolve(URLEncoder.encode(to, StandardCharsets.UTF_8) + ".txt");
		Files.writeString(file, subject + "\n\n" + text);
		log.warn("MAIL_HOST is not set, so this email was only saved to {}\n{}\n\n{}", file, subject, text);
	}
}
