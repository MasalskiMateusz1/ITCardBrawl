package com.example.itcardbrawl.api;

import com.example.itcardbrawl.game.CardInstance;
import com.example.itcardbrawl.game.Language;
import com.example.itcardbrawl.game.Match.Side;
import com.example.itcardbrawl.game.MatchEvent;
import com.example.itcardbrawl.game.MatchEvent.AbilityTriggered;
import com.example.itcardbrawl.game.MatchEvent.Attacked;
import com.example.itcardbrawl.game.MatchEvent.BudgetChanged;
import com.example.itcardbrawl.game.MatchEvent.CardBurned;
import com.example.itcardbrawl.game.MatchEvent.CardDrawn;
import com.example.itcardbrawl.game.MatchEvent.CardPlayed;
import com.example.itcardbrawl.game.MatchEvent.CharacterDefeated;
import com.example.itcardbrawl.game.MatchEvent.CharacterHealthChanged;
import com.example.itcardbrawl.game.MatchEvent.EventExpired;
import com.example.itcardbrawl.game.MatchEvent.EffectApplied;
import com.example.itcardbrawl.game.MatchEvent.HpChanged;
import com.example.itcardbrawl.game.MatchEvent.MatchEnded;
import com.example.itcardbrawl.game.MatchEvent.MoveExplained;
import com.example.itcardbrawl.game.MatchEvent.TurnEnded;
import com.example.itcardbrawl.game.MatchEvent.TurnStarted;
import com.example.itcardbrawl.game.MatchResult;
import com.example.itcardbrawl.game.MatchRules;
import com.example.itcardbrawl.game.PolishNumberForms;

import org.springframework.stereotype.Component;

/**
 * Composes match log sentences from a viewer's perspective: the viewer's side is "Ty" (pl) / "You" (en), the other
 * side is "Przeciwnik" (pl) / "Opponent" (en). Card names come from the catalog in the request language. Cards drawn
 * by the other side are not revealed.
 */
@Component
public class MatchLogFormatter {

	public String format(MatchEvent event, Side viewer, Language language) {
		return switch (event) {
			case TurnStarted e -> mine(viewer, e.side())
					? text(language, "Twoja tura %d".formatted(e.turn()), "Your turn %d".formatted(e.turn()))
					: text(language, "Tura przeciwnika %d".formatted(e.turn()), "Opponent's turn %d".formatted(e.turn()));
			case CardDrawn e -> mine(viewer, e.side())
					? text(language, "Dobierasz: " + name(e.card(), language), "You draw: " + name(e.card(), language))
					: text(language, "Przeciwnik dobiera kartę", "Opponent draws a card");
			case CardBurned e -> mine(viewer, e.side())
					? text(language, "Pełna ręka, karta na cmentarz: " + name(e.card(), language),
							"Hand full, card burned: " + name(e.card(), language))
					: text(language, "Pełna ręka przeciwnika, karta na cmentarz: " + name(e.card(), language),
							"Opponent's hand full, card burned: " + name(e.card(), language));
			case CardPlayed e -> mine(viewer, e.side())
					? text(language, "Zagrywasz: " + name(e.card(), language), "You play: " + name(e.card(), language))
					: text(language, "Przeciwnik zagrywa: " + name(e.card(), language),
							"Opponent plays: " + name(e.card(), language));
			case EffectApplied e -> effectApplied(e, viewer, language);
			case AbilityTriggered e -> abilityTriggered(e, viewer, language);
			case Attacked e -> attacked(e, viewer, language);
			case HpChanged e -> mine(viewer, e.affected())
					? text(language, "Twoje HP: %s → %s/%d".formatted(hp(e.from()), hp(e.to()), MatchRules.MAX_HP),
							"Your HP: %s → %s/%d".formatted(hp(e.from()), hp(e.to()), MatchRules.MAX_HP))
					: text(language, "HP przeciwnika: %s → %s/%d".formatted(hp(e.from()), hp(e.to()), MatchRules.MAX_HP),
							"Opponent HP: %s → %s/%d".formatted(hp(e.from()), hp(e.to()), MatchRules.MAX_HP));
			case CharacterDefeated e -> mine(viewer, e.side())
					? text(language, "Twoja postać pokonana: " + name(e.card(), language),
							"Your character is defeated: " + name(e.card(), language))
					: text(language, "Postać przeciwnika pokonana: " + name(e.card(), language),
							"Opponent's character is defeated: " + name(e.card(), language));
			case EventExpired e -> mine(viewer, e.side())
					? text(language, "Twoje wydarzenie wygasa: " + name(e.card(), language),
							"Your event expires: " + name(e.card(), language))
					: text(language, "Wydarzenie przeciwnika wygasa: " + name(e.card(), language),
							"Opponent's event expires: " + name(e.card(), language));
			case TurnEnded e -> mine(viewer, e.side())
					? text(language, "Kończysz turę", "You end your turn")
					: text(language, "Przeciwnik kończy turę", "Opponent ends their turn");
			case MatchEnded e -> matchEnded(e.result(), viewer, language);
			case MoveExplained e -> moveExplained(e, language);
			// FX-only events are filtered out by MatchEvent.visibleInLog before formatting and never reach here.
			case CharacterHealthChanged e -> throw new IllegalArgumentException("Zdarzenie poza dziennikiem: " + e);
			case BudgetChanged e -> throw new IllegalArgumentException("Zdarzenie poza dziennikiem: " + e);
		};
	}

	// Computer move reason: a factual sentence prefixed "Przeciwnik:" / "Opponent:", from card, target, number only.
	// The event's side is not checked: MoveExplained is written only for the computer (ComputerOpponent, or the
	// tutorial's scripted opponent), whose viewer is always the other side.
	private static String moveExplained(MoveExplained e, Language language) {
		String card = e.card() != null ? name(e.card(), language) : "";
		String target = e.target() != null ? name(e.target(), language) : "";
		int amount = e.amount();
		return switch (e.reason()) {
			case LETHAL -> text(language,
					"Przeciwnik: kończy partię — %s zadaje Ci %d %s".formatted(card, amount, PolishNumberForms.damage(amount)),
					"Opponent: finishes the match — %s deals you %d damage".formatted(card, amount));
			case REMOVE_THREAT -> text(language, "Przeciwnik: %s usuwa Twoją postać %s".formatted(card, target),
					"Opponent: %s removes your %s".formatted(card, target));
			case FAVORABLE_TRADE -> text(language,
					"Przeciwnik: %s atakuje %s — wymiana jest dla niego korzystna".formatted(card, target),
					"Opponent: %s attacks %s — the trade favours the opponent".formatted(card, target));
			case OPEN_GUARD -> text(language,
					"Przeciwnik: %s atakuje %s, żeby przebić się przez Ochronę".formatted(card, target),
					"Opponent: %s attacks %s to break through Guard".formatted(card, target));
			case PRESSURE -> text(language,
					"Przeciwnik: naciska na Twoje HP — %s zadaje Ci %d %s".formatted(card, amount,
							PolishNumberForms.damage(amount)),
					"Opponent: pressures your HP — %s deals you %d damage".formatted(card, amount));
			case DEVELOP_BOARD -> text(language, "Przeciwnik: rozbudowuje stół — wystawia %s".formatted(card),
					"Opponent: develops the board — plays %s".formatted(card));
			case STRENGTHEN -> e.target() != null
					? text(language, "Przeciwnik: wzmacnia swoją postać %s — %s".formatted(target, card),
							"Opponent: strengthens their %s — %s".formatted(target, card))
					: text(language, "Przeciwnik: wzmacnia swoje postacie — %s".formatted(card),
							"Opponent: strengthens their characters — %s".formatted(card));
			case WEAKEN -> e.target() != null
					? text(language, "Przeciwnik: osłabia Twoją postać %s — %s".formatted(target, card),
							"Opponent: weakens your %s — %s".formatted(target, card))
					: text(language, "Przeciwnik: osłabia Twoje postacie — %s".formatted(card),
							"Opponent: weakens your characters — %s".formatted(card));
			case DEFEND -> amount > 0
					? text(language, "Przeciwnik: broni się — %s leczy jego HP o %d".formatted(card, amount),
							"Opponent: defends — %s heals their HP by %d".formatted(card, amount))
					: text(language, "Przeciwnik: broni się — %s".formatted(card),
							"Opponent: defends — %s".formatted(card));
			case DRAW_CARDS -> text(language,
					"Przeciwnik: uzupełnia rękę — %s daje mu %d %s".formatted(card, amount,
							PolishNumberForms.form(amount, "kartę", "karty", "kart")),
					"Opponent: refills their hand — %s gives them %d %s".formatted(card, amount,
							amount == 1 ? "card" : "cards"));
			case GAIN_BUDGET -> text(language, "Przeciwnik: zwiększa budżet o %d — %s".formatted(amount, card),
					"Opponent: increases their budget by %d — %s".formatted(amount, card));
			case END_NO_GAIN -> text(language, "Przeciwnik: kończy turę — żaden ruch nie poprawia jego sytuacji",
					"Opponent: ends the turn — no move improves the position");
			case END_NO_MOVES -> text(language, "Przeciwnik: kończy turę — nie ma już żadnego ruchu",
					"Opponent: ends the turn — no moves left");
		};
	}

	private static String effectApplied(EffectApplied e, Side viewer, Language language) {
		String description = e.effect().describe().in(language);
		String target = e.targetCharacter() != null ? " — " + name(e.targetCharacter(), language)
				: e.targetPlayer() != null ? (mine(viewer, e.targetPlayer())
						? text(language, " — Twoje HP", " — your HP")
						: text(language, " — HP przeciwnika", " — opponent HP")) : "";
		String card = name(e.card(), language);
		String prefix = mine(viewer, e.side())
				? text(language, "Twoje wydarzenie " + card, "Your event " + card)
				: text(language, "Wydarzenie przeciwnika " + card, "Opponent's event " + card);
		return prefix + ": " + description + target;
	}

	private static String abilityTriggered(AbilityTriggered e, Side viewer, Language language) {
		String card = name(e.card(), language);
		int amount = e.amount();
		return switch (e.keyword()) {
			case ON_PLAY_DAMAGE, OVERTIME -> mine(viewer, e.side())
					? text(language, "%s zadaje przeciwnikowi %d %s".formatted(card, amount, PolishNumberForms.damage(amount)),
							"%s deals %d damage to the opponent".formatted(card, amount))
					: text(language, "%s zadaje Ci %d %s".formatted(card, amount, PolishNumberForms.damage(amount)),
							"%s deals you %d damage".formatted(card, amount));
			case HEAL -> mine(viewer, e.side())
					? text(language, "%s leczy Twoje HP o %d".formatted(card, amount),
							"%s heals your HP by %d".formatted(card, amount))
					: text(language, "%s leczy HP przeciwnika o %d".formatted(card, amount),
							"%s heals opponent HP by %d".formatted(card, amount));
			// Static abilities do not trigger as an event, but the switch must be exhaustive.
			case GUARD, RUSH -> card + ": " + e.keyword().describe(amount).in(language);
		};
	}

	private static String attacked(Attacked e, Side viewer, Language language) {
		String attacker = name(e.attacker(), language);
		if (e.target() == null) {
			return mine(viewer, e.side())
					? text(language, "%s atakuje przeciwnika i zadaje %d %s".formatted(attacker, e.damageDealt(),
									PolishNumberForms.damage(e.damageDealt())),
							"%s attacks the opponent for %d damage".formatted(attacker, e.damageDealt()))
					: text(language, "%s atakuje Cię i zadaje %d %s".formatted(attacker, e.damageDealt(),
									PolishNumberForms.damage(e.damageDealt())),
							"%s attacks you for %d damage".formatted(attacker, e.damageDealt()));
		}
		String target = name(e.target(), language);
		return mine(viewer, e.side())
				? text(language,
						"Twoja postać %s atakuje %s: zadaje %d, otrzymuje %d".formatted(attacker, target,
								e.damageDealt(), e.damageTaken()),
						"Your %s attacks %s: deals %d, takes %d".formatted(attacker, target, e.damageDealt(),
								e.damageTaken()))
				: text(language,
						"Przeciwnik: %s atakuje Twoją postać %s: zadaje %d, otrzymuje %d".formatted(attacker, target,
								e.damageDealt(), e.damageTaken()),
						"Opponent's %s attacks your %s: deals %d, takes %d".formatted(attacker, target,
								e.damageDealt(), e.damageTaken()));
	}

	private static String matchEnded(MatchResult result, Side viewer, Language language) {
		boolean won = mine(viewer, result.winner());
		return switch (result.reason()) {
			case HP_DEPLETED -> won
					? text(language, "Wygrywasz: HP przeciwnika spadło do 0 lub niżej", "You win: opponent's HP dropped to 0 or below")
					: text(language, "Przegrywasz: Twoje HP spadło do 0 lub niżej", "You lose: your HP dropped to 0 or below");
			case EMPTY_DECK -> won
					? text(language, "Wygrywasz: przeciwnikowi skończyła się talia", "You win: opponent ran out of cards")
					: text(language, "Przegrywasz: skończyła się Twoja talia", "You lose: your deck ran out");
			case RESIGNED -> won
					? text(language, "Wygrywasz: przeciwnik się poddał", "You win: your opponent resigned")
					: text(language, "Przegrywasz: poddajesz partię", "You lose: you resigned");
			case ABANDONED -> won
					? text(language, "Wygrywasz: przeciwnik opuścił partię — " + timeoutsPl(),
							"You win: your opponent abandoned the match — " + timeoutsEn())
					: text(language, "Przegrywasz: opuszczasz partię — " + timeoutsPl(),
							"You lose: you abandoned the match — " + timeoutsEn());
		};
	}

	// "czas tury minął 3 razy z rzędu" / "3 turns in a row timed out".
	private static String timeoutsPl() {
		int count = MatchRules.ABANDON_AFTER_TIMEOUTS;
		return "czas tury minął %d %s z rzędu".formatted(count, PolishNumberForms.form(count, "raz", "razy", "razy"));
	}

	private static String timeoutsEn() {
		return "%d turns in a row timed out".formatted(MatchRules.ABANDON_AFTER_TIMEOUTS);
	}

	// Negative HP with a typographic minus sign (U+2212).
	private static String hp(int value) {
		return value < 0 ? "−" + -value : Integer.toString(value);
	}

	private static boolean mine(Side viewer, Side side) {
		return side == viewer;
	}

	private static String name(CardInstance card, Language language) {
		return card.card().name().in(language);
	}

	private static String text(Language language, String pl, String en) {
		return switch (language) {
			case PL -> pl;
			case EN -> en;
		};
	}

}
