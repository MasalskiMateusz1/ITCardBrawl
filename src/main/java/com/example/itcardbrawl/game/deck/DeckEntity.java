package com.example.itcardbrawl.game.deck;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import jakarta.persistence.CascadeType;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.OneToMany;
import jakarta.persistence.Table;

/** A player's deck ({@code decks}); its cards are {@link DeckCardEntity} rows. The faction never changes. */
@Entity
@Table(name = "decks")
public class DeckEntity {

	@Id
	@GeneratedValue(strategy = GenerationType.UUID)
	private UUID id;

	@Column(name = "player_key", nullable = false, updatable = false)
	private String playerKey;

	@Column(name = "name", nullable = false, length = 40)
	private String name;

	@Column(name = "faction_id", nullable = false, updatable = false)
	private String factionId;

	@Column(name = "created_at", nullable = false, updatable = false)
	private Instant createdAt;

	@Column(name = "updated_at", nullable = false)
	private Instant updatedAt;

	@OneToMany(mappedBy = "deck", cascade = CascadeType.ALL, orphanRemoval = true)
	private List<DeckCardEntity> cards = new ArrayList<>();

	protected DeckEntity() {
	}

	public DeckEntity(String playerKey, String name, String factionId, Instant now) {
		this.playerKey = playerKey;
		this.name = name;
		this.factionId = factionId;
		this.createdAt = now;
		this.updatedAt = now;
	}

	public UUID id() {
		return id;
	}

	public String playerKey() {
		return playerKey;
	}

	public String name() {
		return name;
	}

	public String factionId() {
		return factionId;
	}

	public Instant createdAt() {
		return createdAt;
	}

	public Instant updatedAt() {
		return updatedAt;
	}

	public List<DeckCardEntity> cards() {
		return Collections.unmodifiableList(cards);
	}

	public void rename(String name, Instant now) {
		this.name = name;
		this.updatedAt = now;
	}

	/**
	 * Replaces the deck's cards with the given copies per card id. Rows of cards that stay are updated in place rather
	 * than removed and added again: Hibernate flushes inserts before deletes, which would clash on the primary key.
	 */
	public void replaceCards(Map<String, Short> copiesByCard, Instant now) {
		cards.removeIf(card -> !copiesByCard.containsKey(card.cardId()));
		copiesByCard.forEach((cardId, copies) -> cards.stream()
			.filter(card -> card.cardId().equals(cardId))
			.findFirst()
			.ifPresentOrElse(card -> card.copies(copies), () -> cards.add(new DeckCardEntity(this, cardId, copies))));
		this.updatedAt = now;
	}

}
