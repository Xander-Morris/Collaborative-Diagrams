package com.collabdiagrams.web;

import org.springframework.http.HttpStatus;
import org.springframework.web.ErrorResponseException;

/** An expected failure, returned to the client as an RFC 9457 problem document. */
public class ApiException extends ErrorResponseException {

	private ApiException(HttpStatus status, String detail) {
		super(status);
		setDetail(detail);
	}

	public static ApiException badRequest(String detail) {
		return new ApiException(HttpStatus.BAD_REQUEST, detail);
	}

	public static ApiException unauthorized(String detail) {
		return new ApiException(HttpStatus.UNAUTHORIZED, detail);
	}

	public static ApiException forbidden(String detail) {
		return new ApiException(HttpStatus.FORBIDDEN, detail);
	}

	public static ApiException notFound(String detail) {
		return new ApiException(HttpStatus.NOT_FOUND, detail);
	}

	public static ApiException conflict(String detail) {
		return new ApiException(HttpStatus.CONFLICT, detail);
	}

	public static ApiException tooManyRequests(String detail) {
		return new ApiException(HttpStatus.TOO_MANY_REQUESTS, detail);
	}

	public static ApiException unavailable(String detail) {
		return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, detail);
	}
}
