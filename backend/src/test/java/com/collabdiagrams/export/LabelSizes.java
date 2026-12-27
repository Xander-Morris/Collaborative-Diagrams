package com.collabdiagrams.export;

/** Lets tests elsewhere measure text without starting the server. */
public final class LabelSizes {

	private LabelSizes() {
	}

	public static LabelSize create() {
		try {
			return new LabelSize(new Typeface());
		}
		catch (Exception ex) {
			throw new IllegalStateException(ex);
		}
	}
}
