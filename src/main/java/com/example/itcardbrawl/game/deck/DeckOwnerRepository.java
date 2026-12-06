package com.example.itcardbrawl.game.deck;

import java.time.Instant;
import java.util.Optional;

import jakarta.persistence.LockModeType;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface DeckOwnerRepository extends JpaRepository<DeckOwnerEntity, String> {

	/**
	 * Creates the player's owner row unless it exists. Exactly one of several concurrent callers gets 1 (a concurrent
	 * caller waits for the inserting transaction and then gets 0), so only that one seeds the starter decks.
	 *
	 * @return 1 when this call created the row, 0 when it already existed
	 */
	@Modifying
	@Query(value = "insert into deck_owners (player_key, seeded_at) values (:playerKey, :seededAt) "
			+ "on conflict (player_key) do nothing", nativeQuery = true)
	int claim(@Param("playerKey") String playerKey, @Param("seededAt") Instant seededAt);

	/** The player's owner row, locked until the end of the transaction ({@code SELECT ... FOR UPDATE}). */
	@Lock(LockModeType.PESSIMISTIC_WRITE)
	@Query("select o from DeckOwnerEntity o where o.playerKey = :playerKey")
	Optional<DeckOwnerEntity> lock(@Param("playerKey") String playerKey);

}
