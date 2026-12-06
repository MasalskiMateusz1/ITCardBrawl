package com.example.itcardbrawl.game.deck;

import java.io.Serial;
import java.io.Serializable;
import java.util.Objects;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import jakarta.persistence.EmbeddedId;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.MapsId;
import jakarta.persistence.Table;

/**
 * One card of a deck and its copies ({@code deck_cards}). The card id is not checked against the catalog here: a
 * card the catalog no longer has makes the deck invalid, not unreadable.
 */
@Entity
@Table(name = "deck_cards")
public class DeckCardEntity {

	@EmbeddedId
	private Key id;

	@MapsId("deckId")
	@ManyToOne(fetch = FetchType.LAZY, optional = false)
	@JoinColumn(name = "deck_id")
	private DeckEntity deck;

	// smallint in the schema: a short, since Hibernate's validation refuses an int against int2.
	@Column(name = "copies", nullable = false)
	private short copies;

	protected DeckCardEntity() {
	}

	DeckCardEntity(DeckEntity deck, String cardId, short copies) {
		this.id = new Key(null, cardId);
		this.deck = deck;
		this.copies = copies;
	}

	public String cardId() {
		return id.cardId;
	}

	public short copies() {
		return copies;
	}

	void copies(short copies) {
		this.copies = copies;
	}

	/** The primary key: the deck and the card. */
	@Embeddable
	public static class Key implements Serializable {

		@Serial
		private static final long serialVersionUID = 1L;

		@Column(name = "deck_id")
		private UUID deckId;

		@Column(name = "card_id")
		private String cardId;

		protected Key() {
		}

		Key(UUID deckId, String cardId) {
			this.deckId = deckId;
			this.cardId = cardId;
		}

		@Override
		public boolean equals(Object other) {
			return other instanceof Key key && Objects.equals(deckId, key.deckId) && Objects.equals(cardId, key.cardId);
		}

		@Override
		public int hashCode() {
			return Objects.hash(deckId, cardId);
		}

	}

}
