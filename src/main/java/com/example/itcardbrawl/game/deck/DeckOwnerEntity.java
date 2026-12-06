package com.example.itcardbrawl.game.deck;

import java.time.Instant;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/**
 * A player who has decks ({@code deck_owners}). The row is created once, when the player's starter decks are seeded
 * ({@link DeckOwnerRepository#claim}), and every deck write locks it to serialize the player's check-then-act rules.
 */
@Entity
@Table(name = "deck_owners")
public class DeckOwnerEntity {

	@Id
	@Column(name = "player_key")
	private String playerKey;

	@Column(name = "seeded_at", nullable = false)
	private Instant seededAt;

	protected DeckOwnerEntity() {
	}

	public String playerKey() {
		return playerKey;
	}

	public Instant seededAt() {
		return seededAt;
	}

}
