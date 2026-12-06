package com.example.itcardbrawl.game.deck;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;

public interface DeckRepository extends JpaRepository<DeckEntity, UUID> {

	/** The player's decks with their cards, most recently changed first. */
	@EntityGraph(attributePaths = "cards")
	List<DeckEntity> findByPlayerKeyOrderByUpdatedAtDescNameAsc(String playerKey);

	/** The deck with its cards when it belongs to the player; empty for another player's deck. */
	@EntityGraph(attributePaths = "cards")
	Optional<DeckEntity> findByIdAndPlayerKey(UUID id, String playerKey);

	long countByPlayerKey(String playerKey);

	boolean existsByPlayerKeyAndNameIgnoreCase(String playerKey, String name);

	boolean existsByPlayerKeyAndNameIgnoreCaseAndIdNot(String playerKey, String name, UUID id);

}
