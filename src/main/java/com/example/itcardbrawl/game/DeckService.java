package com.example.itcardbrawl.game;

import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import com.example.itcardbrawl.game.deck.DeckCardEntity;
import com.example.itcardbrawl.game.deck.DeckEntity;
import com.example.itcardbrawl.game.deck.DeckOwnerRepository;
import com.example.itcardbrawl.game.deck.DeckRepository;

import org.hibernate.exception.ConstraintViolationException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * The players' own decks: list, read, create, edit, delete and pick one for a match, always scoped by the player key
 * (another player's deck does not exist for the caller).
 *
 * <p>A player's first deck list (or first created deck) seeds the catalog's starter decks as their own editable
 * decks, exactly once. Seeding, {@link #MAX_DECKS} and "the last deck stays" are check-then-act rules: every write
 * runs in one transaction that first locks the player's {@code deck_owners} row, so a player's writes are serialized.
 * The row is claimed with {@code INSERT ... ON CONFLICT DO NOTHING}, so of two parallel first requests only one seeds.
 *
 * <p>Stored decks are checked against the current catalog on every read: a deck the catalog no longer allows (e.g. a
 * removed card) is reported as invalid, can be fixed in the editor and cannot start a match.
 */
@Service
public class DeckService {

	public static final int MAX_DECKS = 20;

	public static final int MAX_NAME_LENGTH = 40;

	// The deck name unique index (V1__decks.sql), the database's own guard against a duplicate name.
	private static final String NAME_INDEX = "decks_player_key_name_uq";

	private final CardCatalog catalog;

	private final DeckRepository decks;

	private final DeckOwnerRepository owners;

	private final Clock clock;

	public DeckService(CardCatalog catalog, DeckRepository decks, DeckOwnerRepository owners, Clock clock) {
		this.catalog = catalog;
		this.decks = decks;
		this.owners = owners;
		this.clock = clock;
	}

	/** A deck on the player's list. {@code cardCount} adds up the copies. */
	public record Summary(UUID id, String name, String factionId, int cardCount, boolean valid) {
	}

	/** A deck with its cards (catalog pool order, unknown cards last) and its problems against today's catalog. */
	public record Details(UUID id, String name, String factionId, List<DeckEntry> cards, boolean valid,
			List<DeckProblem> problems) {

		public Details {
			cards = List.copyOf(cards);
			problems = List.copyOf(problems);
		}

	}

	/**
	 * The player's decks, most recently changed first; the first call seeds the starter decks, named after their
	 * faction in {@code language}.
	 */
	@Transactional
	public List<Summary> list(String playerKey, Language language) {
		// A seeded player's list is a plain read: the owner row and the starter decks commit together, so once the row
		// is visible the decks are too. Only a first call claims, locks and seeds.
		if (!owners.existsById(playerKey)) {
			claimOwner(playerKey, language);
		}
		return decks.findByPlayerKeyOrderByUpdatedAtDescNameAsc(playerKey).stream().map(this::summary).toList();
	}

	/** The player's deck; empty when it does not exist or belongs to another player. */
	@Transactional(readOnly = true)
	public Optional<Details> get(String playerKey, UUID id) {
		return find(playerKey, id).map(this::details);
	}

	/**
	 * Creates a deck (seeding the starter decks first, in {@code language}, when this is the player's first deck
	 * request).
	 *
	 * @throws DeckException name invalid or taken, content breaking the rules, or the player at {@link #MAX_DECKS}
	 */
	@Transactional
	public Details create(String playerKey, Language language, String name, String factionId,
			List<DeckEntry> entries) {
		String validName = validName(name);
		requireLegal(factionId, entries);
		claimOwner(playerKey, language);
		if (decks.countByPlayerKey(playerKey) >= MAX_DECKS) {
			throw new DeckException(DeckException.Reason.DECK_LIMIT,
					"Możesz mieć najwyżej %d talii".formatted(MAX_DECKS));
		}
		if (decks.existsByPlayerKeyAndNameIgnoreCase(playerKey, validName)) {
			throw nameTaken();
		}
		Instant now = clock.instant();
		DeckEntity deck = new DeckEntity(playerKey, validName, factionId, now);
		deck.replaceCards(copies(entries), now);
		flush(() -> decks.saveAndFlush(deck));
		return details(deck);
	}

	/**
	 * Renames the deck and replaces its cards; the faction stays.
	 *
	 * @throws DeckException not found, name invalid or taken, or content breaking the rules
	 */
	@Transactional
	public Details update(String playerKey, UUID id, String name, List<DeckEntry> entries) {
		String validName = validName(name);
		lockOwner(playerKey);
		DeckEntity deck = find(playerKey, id).orElseThrow(DeckNotFoundException::new);
		requireLegal(deck.factionId(), entries);
		if (decks.existsByPlayerKeyAndNameIgnoreCaseAndIdNot(playerKey, validName, id)) {
			throw nameTaken();
		}
		Instant now = clock.instant();
		deck.rename(validName, now);
		deck.replaceCards(copies(entries), now);
		flush(decks::flush);
		return details(deck);
	}

	/**
	 * Deletes the deck.
	 *
	 * @throws DeckException not found, or the player's last deck
	 */
	@Transactional
	public void delete(String playerKey, UUID id) {
		lockOwner(playerKey);
		DeckEntity deck = find(playerKey, id).orElseThrow(DeckNotFoundException::new);
		if (decks.countByPlayerKey(playerKey) <= 1) {
			throw new DeckException(DeckException.Reason.LAST_DECK, "Nie można usunąć ostatniej talii");
		}
		decks.delete(deck);
	}

	/**
	 * The player's deck as a snapshot for a match.
	 *
	 * @throws DeckNotFoundException when it does not exist or belongs to another player
	 * @throws DeckInvalidException when it no longer satisfies the deck rules
	 */
	@Transactional(readOnly = true)
	public ChosenDeck choose(String playerKey, UUID id) {
		DeckEntity deck = find(playerKey, id).orElseThrow(DeckNotFoundException::new);
		List<DeckEntry> entries = entries(deck);
		List<DeckProblem> problems = DeckRules.check(catalog, deck.factionId(), entries);
		if (!problems.isEmpty()) {
			throw new DeckInvalidException(problems);
		}
		List<Card> cards = new ArrayList<>();
		for (DeckEntry entry : entries) {
			Card card = catalog.card(entry.card()).orElseThrow();
			for (int i = 0; i < entry.copies(); i++) {
				cards.add(card);
			}
		}
		return new ChosenDeck(catalog.faction(deck.factionId()).orElseThrow(), deck.name(), cards);
	}

	// Claims the player's owner row (seeding the starter decks when this call created it), then locks it.
	private void claimOwner(String playerKey, Language language) {
		Instant now = clock.instant();
		boolean claimed = owners.claim(playerKey, now) == 1;
		lockOwner(playerKey);
		if (claimed) {
			for (Faction faction : catalog.playableFactions()) {
				DeckEntity deck = new DeckEntity(playerKey, faction.name().in(language), faction.id(), now);
				deck.replaceCards(copies(catalog.deckEntries(faction.id())), now);
				decks.save(deck);
			}
		}
	}

	// A player without an owner row has no decks at all, so whatever they ask for does not exist.
	private void lockOwner(String playerKey) {
		owners.lock(playerKey).orElseThrow(DeckNotFoundException::new);
	}

	private Optional<DeckEntity> find(String playerKey, UUID id) {
		return id == null ? Optional.empty() : decks.findByIdAndPlayerKey(id, playerKey);
	}

	private void requireLegal(String factionId, List<DeckEntry> entries) {
		List<DeckProblem> problems = DeckRules.check(catalog, factionId, entries);
		if (!problems.isEmpty()) {
			throw new DeckRejectedException(problems);
		}
	}

	private static String validName(String name) {
		String trimmed = name != null ? name.strip() : "";
		// Control and format characters (a line break, a zero-width space) would make a name look blank or two
		// different names look the same.
		if (trimmed.isEmpty() || trimmed.codePointCount(0, trimmed.length()) > MAX_NAME_LENGTH
				|| trimmed.codePoints().anyMatch(DeckService::invisible)) {
			throw new DeckException(DeckException.Reason.DECK_NAME_INVALID,
					"Nazwa talii musi mieć od 1 do %d znaków, bez znaków niewidocznych".formatted(MAX_NAME_LENGTH));
		}
		return trimmed;
	}

	private static boolean invisible(int codePoint) {
		return Character.isISOControl(codePoint) || Character.getType(codePoint) == Character.FORMAT;
	}

	private static DeckException nameTaken() {
		return new DeckException(DeckException.Reason.DECK_NAME_TAKEN, "Masz już talię o tej nazwie");
	}

	// The locked owner row makes the name check above race-free; the unique index still maps to the same answer.
	private static void flush(Runnable write) {
		try {
			write.run();
		}
		catch (DataIntegrityViolationException ex) {
			// Hibernate's dialect reads the violated constraint's name from the SQL error.
			if (ex.getCause() instanceof ConstraintViolationException cause
					&& NAME_INDEX.equalsIgnoreCase(cause.getConstraintName())) {
				throw nameTaken();
			}
			throw ex;
		}
	}

	// Copies per card of legal entries (entries naming the same card added up).
	private static Map<String, Short> copies(List<DeckEntry> entries) {
		Map<String, Short> copies = new LinkedHashMap<>();
		DeckRules.copiesByCard(entries).forEach((cardId, count) -> copies.put(cardId, count.shortValue()));
		return copies;
	}

	private Summary summary(DeckEntity deck) {
		List<DeckEntry> entries = entries(deck);
		int cardCount = entries.stream().mapToInt(DeckEntry::copies).sum();
		boolean valid = DeckRules.check(catalog, deck.factionId(), entries).isEmpty();
		return new Summary(deck.id(), deck.name(), deck.factionId(), cardCount, valid);
	}

	private Details details(DeckEntity deck) {
		List<DeckEntry> entries = entries(deck);
		List<DeckProblem> problems = DeckRules.check(catalog, deck.factionId(), entries);
		return new Details(deck.id(), deck.name(), deck.factionId(), entries, problems.isEmpty(), problems);
	}

	// The deck's entries in the faction's pool order; cards outside the pool (unknown or foreign) last, by id.
	private List<DeckEntry> entries(DeckEntity deck) {
		Map<String, Integer> position = new LinkedHashMap<>();
		List<Card> pool = catalog.pool(deck.factionId());
		for (int i = 0; i < pool.size(); i++) {
			position.put(pool.get(i).id(), i);
		}
		Function<DeckCardEntity, Integer> rank = card -> position.getOrDefault(card.cardId(), Integer.MAX_VALUE);
		return deck.cards().stream()
			.sorted(Comparator.comparing(rank).thenComparing(DeckCardEntity::cardId))
			.map(card -> new DeckEntry(card.cardId(), card.copies()))
			.collect(Collectors.toList());
	}

}
