package com.collabdiagrams.export;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Optional;

import javax.imageio.ImageIO;
import javax.imageio.stream.MemoryCacheImageInputStream;

import com.collabdiagrams.media.MediaStore;

/** Finds the pictures on the board being drawn. */
interface Pictures {

	/** The most to have in memory of one picture: 16 MB. A small file can hold an enormous one. */
	double MAX_PIXELS = 4_000_000;

	Optional<MediaStore.File> file(String media);

	/** The picture, or the first frame of a GIF. Empty when it is missing, damaged, or WebP, which Java can't read. */
	default Optional<BufferedImage> decode(String media) {
		return file(media).flatMap(file -> {
			try (var input = new MemoryCacheImageInputStream(new ByteArrayInputStream(file.bytes()))) {
				var readers = ImageIO.getImageReaders(input);
				if (!readers.hasNext()) {
					return Optional.empty();
				}
				var reader = readers.next();
				try {
					reader.setInput(input, true, true);
					var pixels = (double) reader.getWidth(0) * reader.getHeight(0);
					var step = (int) Math.ceil(Math.sqrt(pixels / MAX_PIXELS));
					var options = reader.getDefaultReadParam();
					options.setSourceSubsampling(step, step, 0, 0);
					return Optional.of(reader.read(0, options));
				}
				finally {
					reader.dispose();
				}
			}
			catch (IOException | RuntimeException ex) {
				return Optional.empty();
			}
		});
	}
}
