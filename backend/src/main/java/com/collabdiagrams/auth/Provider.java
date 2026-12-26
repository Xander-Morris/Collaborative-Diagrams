package com.collabdiagrams.auth;

/** Who can vouch for someone. */
enum Provider {

	GOOGLE("google_id"), GITHUB("github_id");

	/** Where app_user keeps the provider's id for someone. Unlike their email there, it never changes. */
	final String column;

	Provider(String column) {
		this.column = column;
	}
}
