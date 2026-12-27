package com.collabdiagrams.search;

import java.util.List;

import com.collabdiagrams.auth.UserPrincipal;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
class SearchController {

	private final SearchIndex index;

	SearchController(SearchIndex index) {
		this.index = index;
	}

	record Results(List<SearchIndex.Found> items) {
	}

	/** Postgres can't take the character the pattern leaves out. */
	@GetMapping("/api/search")
	Results search(@AuthenticationPrincipal UserPrincipal user,
			@RequestParam @NotBlank @Size(max = 100) @Pattern(regexp = "[^\\x00]*") String q) {
		return new Results(index.search(user.id(), q));
	}
}
