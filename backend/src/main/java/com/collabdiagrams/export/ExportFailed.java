package com.collabdiagrams.export;

/** An export that can't work however often it is tried. The message is shown to whoever asked for it. */
class ExportFailed extends RuntimeException {

	ExportFailed(String message) {
		super(message);
	}
}
