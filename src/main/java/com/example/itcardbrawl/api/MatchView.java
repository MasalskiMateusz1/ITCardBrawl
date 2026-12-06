package com.example.itcardbrawl.api;

import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.stream.IntStream;

import com.example.itcardbrawl.game.RematchService;
import com.example.itcardbrawl.game.Ability;
import com.example.itcardbrawl.game.AbilityKeyword;
import com.example.itcardbrawl.game.ActiveEvent;
import com.example.itcardbrawl.game.BoardCharacter;
import com.example.itcardbrawl.game.Card;
import com.example.itcardbrawl.game.CardCatalog;
import com.example.itcardbrawl.game.CardInstance;
import com.example.itcardbrawl.game.CardType;
import com.example.itcardbrawl.game.CharacterStats;
import com.example.itcardbrawl.game.Effect;
import com.example.itcardbrawl.game.EffectScope;
import com.example.itcardbrawl.game.Faction;
import com.example.itcardbrawl.game.FxTimings;
import com.example.itcardbrawl.game.Language;
import com.example.itcardbrawl.game.Match;
import com.example.itcardbrawl.game.MatchEvent;
import com.example.itcardbrawl.game.MatchMode;
import com.example.itcardbrawl.game.MatchResult;
import com.example.itcardbrawl.game.MatchRules;
import com.example.itcardbrawl.game.MatchSide;
import com.example.itcardbrawl.game.Move;
import com.example.itcardbrawl.game.Target;

/**
 * The board view from one viewer's perspective: {@code player} is the viewer's side, {@code opponent} the other one,
 * and every {@link Match.Side} in the view is relative to the viewer ({@link Match.Side#relativeTo}), so
 * {@code PLAYER} always means the viewer. The opponent is visible through the board, active events and counters —
 * their hand and deck order never leave the server. Texts (faction names, card names and text, log) are in the
 * request language; match and card identifiers do not depend on the language. {@code mode} tells a match against the
 * computer from one between two players. {@code version} is the version of the stored match entry the view was rendered
 * from ({@link com.example.itcardbrawl.game.MatchOutcome#version()}), so the SPA can order views from any source (REST
 * responses and STOMP pushes); views built without an outcome carry 0. {@code tutorial} is the current tutorial step
 * while a {@link MatchMode#TUTORIAL} match's script runs, {@code null} otherwise.
 */
public record MatchView(UUID matchId, long version, Match.Status status, TurnView turn, PlayerView player,
		OpponentView opponent, ResultView result, List<LogEntryView> log, List<ReplayStepView> replay, List<ActionView> actions, int fxMs,
		MatchMode mode, RematchService.View rematch, TutorialView tutorial) {

	MatchView withRematch(RematchService.View offer) {
		return new MatchView(matchId, version, status, turn, player, opponent, result, log, replay, actions, fxMs, mode,
				offer, tutorial);
	}

	MatchView withTutorial(TutorialView step) {
		return new MatchView(matchId, version, status, turn, player, opponent, result, log, replay, actions, fxMs, mode,
				rematch, step);
	}

	/** The same view with no turn limit (a tutorial's scripted turns are untimed). */
	MatchView withoutTimeLimit() {
		TurnView untimed = new TurnView(turn.number(), turn.active(), null, 0);
		return new MatchView(matchId, version, status, untimed, player, opponent, result, log, replay, actions, fxMs,
				mode, rematch, tutorial);
	}

	/** The number of visible log entries sent (FX-only events do not count). */
	static final int LOG_LIMIT = 100;

	/**
	 * A view for {@code viewer} without actions (an empty move fragment and an empty fragment for the first replay
	 * step) and without a turn bonus, in which only the viewer's turns have a time limit. Its version is 0.
	 */
	public static MatchView of(Match match, List<Match> replay, Match.Side viewer, CardCatalog catalog,
			MatchLogFormatter formatter, Language language, List<Move> legalMoves) {
		return of(match, replay, replay.isEmpty() ? 0 : replay.getFirst().log().size(), match.log().size(), 0, viewer,
				Set.of(viewer), catalog, formatter, language, legalMoves);
	}

	/**
	 * @param replayBaseLogSize the log size before the first replay step (its actions start there)
	 * @param moveBaseLogSize the log size before the player's in-turn move ({@code actions} start there); the final
	 * log size when the response carries no such move
	 * @param bonusSeconds the card-play bonus granted so far in the current turn
	 * ({@link com.example.itcardbrawl.game.MatchStore.Entry#bonusSeconds()})
	 * @param viewer the absolute side the view is rendered for
	 * @param humanSides the absolute sides controlled by players: their turns have a time limit
	 * @param legalMoves the viewer's legal moves
	 * @return a view with version 0 (no stored entry)
	 */
	public static MatchView of(Match match, List<Match> replay, int replayBaseLogSize, int moveBaseLogSize,
			int bonusSeconds, Match.Side viewer, Set<Match.Side> humanSides, CardCatalog catalog,
			MatchLogFormatter formatter, Language language, List<Move> legalMoves) {
		return of(match, replay, replayBaseLogSize, moveBaseLogSize, bonusSeconds, viewer, humanSides,
				humanSides.size() > 1 ? MatchMode.PVP : MatchMode.COMPUTER, null, 0, catalog, formatter, language,
				legalMoves);
	}

	/**
	 * @param mode whether the match is played against the computer or between two players
	 * @param opponentProfile the other player's name and avatar; {@code null} for the computer
	 * @param version the version of the stored match entry the view is rendered from
	 * ({@link com.example.itcardbrawl.game.MatchStore.Entry#version()})
	 * @see #of(Match, List, int, int, int, Match.Side, Set, CardCatalog, MatchLogFormatter, Language, List)
	 */
	public static MatchView of(Match match, List<Match> replay, int replayBaseLogSize, int moveBaseLogSize,
			int bonusSeconds, Match.Side viewer, Set<Match.Side> humanSides, MatchMode mode,
			PlayerProfile opponentProfile, long version, CardCatalog catalog, MatchLogFormatter formatter,
			Language language, List<Move> legalMoves) {
		List<MatchEvent> visibleLog = match.log().stream().filter(MatchEvent::visibleInLog).toList();
		int dropped = Math.max(0, visibleLog.size() - LOG_LIMIT);
		List<ActionView> actions = ActionView.fromLog(match, moveBaseLogSize, viewer, language);
		return new MatchView(match.id(), version, match.status(), TurnView.of(match, bonusSeconds, viewer, humanSides),
				PlayerView.of(match, viewer, catalog, language, legalMoves),
				OpponentView.of(match, viewer, language, legalMoves, opponentProfile),
				ResultView.of(match.result(), viewer),
				visibleLog.subList(dropped, visibleLog.size()).stream()
					.map(event -> LogEntryView.of(event, viewer, formatter, language)).toList(),
				IntStream.range(0, replay.size())
					.mapToObj(i -> ReplayStepView.of(replay.get(i), i == 0 ? null : replay.get(i - 1),
							i == 0 ? replayBaseLogSize : replay.get(i - 1).log().size(), dropped, viewer, humanSides,
							opponentProfile, catalog, formatter, language))
					.toList(),
				actions, actions.stream().mapToInt(ActionView::durationMs).sum(), mode, null, null);
	}

	/**
	 * The board state after one computer move. {@code reason} is the reason for the move that led to this step
	 * (the {@code MoveExplained} entry from the log fragment added in this step), or {@code null} for the starting
	 * step — its log ends at the previous turn, so it contains no reason for the current move. {@code logSize} counts
	 * visible log entries only. {@code actions} are the log fragment added in this step (for the starting step: since
	 * the log size before the end of the player's turn). {@code fxMs} is how long the SPA shows the step
	 * ({@link FxTimings#stepMs}: the sum of its actions, at least {@link MatchRules#REPLAY_STEP}).
	 */
	public record ReplayStepView(TurnView turn, Match.Status status, ResultView result, PlayerView player,
			OpponentView opponent, int logSize, String reason, List<ActionView> actions, int fxMs) {

		static ReplayStepView of(Match step, Match previous, int baseLogSize, int droppedLog, Match.Side viewer,
				Set<Match.Side> humanSides, PlayerProfile opponentProfile, CardCatalog catalog,
				MatchLogFormatter formatter, Language language) {
			int visible = (int) step.log().stream().filter(MatchEvent::visibleInLog).count();
			return new ReplayStepView(TurnView.of(step, 0, viewer, humanSides), step.status(),
					ResultView.of(step.result(), viewer), PlayerView.of(step, viewer, catalog, language, List.of()),
					OpponentView.of(step, viewer, language, List.of(), opponentProfile),
					Math.max(0, visible - droppedLog),
					reason(step, previous, viewer, formatter, language),
					ActionView.fromLog(step, baseLogSize, viewer, language), FxTimings.stepMs(step, baseLogSize, viewer));
		}

		private static String reason(Match step, Match previous, Match.Side viewer, MatchLogFormatter formatter,
				Language language) {
			if (previous == null) {
				return null;
			}
			List<MatchEvent> log = step.log();
			return log.subList(Math.min(previous.log().size(), log.size()), log.size()).stream()
				.filter(MatchEvent.MoveExplained.class::isInstance)
				.reduce((first, second) -> second)
				.map(event -> formatter.format(event, viewer, language))
				.orElse(null);
		}

	}

	/**
	 * {@code active} is relative to the viewer. {@code timeLimitSeconds} is the turn limit
	 * ({@link MatchRules#TURN_LIMIT}) while a player's side is active in a match in progress (the viewer's or, in PvP,
	 * the other player's), {@code null} otherwise. The SPA counts it down from the end of the replay; the server keeps
	 * its own deadline, so the countdown does not depend on the client's clock. {@code bonusSeconds} is the card-play
	 * bonus ({@link MatchRules#CARD_PLAY_BONUS}) granted so far in that turn, 0 otherwise; the SPA adds its growth to
	 * the countdown.
	 */
	public record TurnView(int number, Match.Side active, Integer timeLimitSeconds, int bonusSeconds) {

		static TurnView of(Match match, int bonusSeconds, Match.Side viewer, Set<Match.Side> humanSides) {
			boolean humanTurn = match.status() == Match.Status.IN_PROGRESS && humanSides.contains(match.activeSide());
			return new TurnView(match.turnNumber(), match.activeSide().relativeTo(viewer),
					humanTurn ? (int) MatchRules.TURN_LIMIT.toSeconds() : null, humanTurn ? bonusSeconds : 0);
		}

	}

	public record FactionRef(String id, String name) {

		static FactionRef of(Faction faction, Language language) {
			return new FactionRef(faction.id(), faction.name().in(language));
		}

	}

	public record BudgetView(int current, int max) {

		static BudgetView of(MatchSide side) {
			return new BudgetView(side.budgetCurrent(), side.budgetMax());
		}

	}

	public record PlayerView(FactionRef faction, int hp, int maxHp, BudgetView budget, int deckCount,
			List<HandCardView> hand, List<BoardCharacterView> board, List<ActiveEventView> activeEvents,
			int graveyardCount, PlayedEventView lastEvent, List<GraveyardCardView> graveyard) {

		static PlayerView of(Match match, Match.Side viewer, CardCatalog catalog, Language language,
				List<Move> legalMoves) {
			MatchSide player = match.side(viewer);
			return new PlayerView(FactionRef.of(player.faction(), language), player.hp(), MatchRules.MAX_HP,
					BudgetView.of(player), player.deck().size(),
					player.hand().stream()
						.map(card -> HandCardView.of(card, viewer, catalog, language, legalMoves)).toList(),
					BoardCharacterView.listOf(match, viewer, viewer, language, legalMoves),
					ActiveEventView.listOf(match, viewer, language), player.graveyard().size(),
					PlayedEventView.last(match, viewer, language), GraveyardCardView.listOf(player, language));
		}

	}

	/** {@code profile} is the other player's name and avatar; {@code null} when the opponent is the computer. */
	public record OpponentView(FactionRef faction, int hp, int maxHp, BudgetView budget, int deckCount,
			int handCount, List<BoardCharacterView> board, List<ActiveEventView> activeEvents, int graveyardCount,
			PlayedEventView lastEvent, List<GraveyardCardView> graveyard, PlayerProfile profile) {

		static OpponentView of(Match match, Match.Side viewer, Language language, List<Move> legalMoves,
				PlayerProfile profile) {
			Match.Side side = viewer.opponent();
			MatchSide opponent = match.side(side);
			return new OpponentView(FactionRef.of(opponent.faction(), language), opponent.hp(),
					MatchRules.MAX_HP, BudgetView.of(opponent), opponent.deck().size(), opponent.hand().size(),
					BoardCharacterView.listOf(match, side, viewer, language, legalMoves),
					ActiveEventView.listOf(match, side, language), opponent.graveyard().size(),
					PlayedEventView.last(match, side, language), GraveyardCardView.listOf(opponent, language),
					profile);
		}

	}

	public record HandCardView(int instanceId, String cardId, String name, CardType type, int cost, String text,
			boolean neutral, Integer attack, Integer health, AbilityView ability, Integer duration,
			List<EffectView> effects, boolean requiresTarget, boolean playable, List<TargetView> targets,
			String faction) {

		static HandCardView of(CardInstance instance, Match.Side viewer, CardCatalog catalog, Language language,
				List<Move> legalMoves) {
			Card card = instance.card();
			List<Move.PlayCard> plays = legalMoves.stream().filter(Move.PlayCard.class::isInstance)
					.map(Move.PlayCard.class::cast).filter(play -> play.instanceId() == instance.instanceId()).toList();
			List<TargetView> targets = plays.stream().map(Move.PlayCard::target).filter(target -> target != null)
					.map(target -> TargetView.of(target, viewer)).distinct().toList();
			return new HandCardView(instance.instanceId(), card.id(), card.name().in(language), card.type(), card.cost(),
					card.text().in(language), catalog.isNeutral(card), card.attack(), card.health(),
					AbilityView.of(card.ability(), language), card.duration(),
					card.effects() == null ? List.of() : card.effects().stream()
						.map(effect -> EffectView.of(effect, language)).toList(),
					card.effects() != null && card.effects().stream().anyMatch(effect -> effect.scope() == EffectScope.TARGET),
					!plays.isEmpty(), targets, card.faction());
		}

	}

	public record BoardCharacterView(int instanceId, String cardId, String name, int attack, int health, int damage,
			boolean canAttack, AbilityView ability, int baseAttack, int baseHealth, Set<AbilityKeyword> keywords,
			boolean trapped, List<TargetView> attackTargets, int cost, String faction) {

		/** {@code owner} is absolute; only the viewer's own characters can attack. */
		static List<BoardCharacterView> listOf(Match match, Match.Side owner, Match.Side viewer, Language language,
				List<Move> legalMoves) {
			return match.side(owner).board().stream()
					.map(character -> of(match, owner, viewer, character, language, legalMoves)).toList();
		}

		static BoardCharacterView of(Match match, Match.Side owner, Match.Side viewer, BoardCharacter character,
				Language language, List<Move> legalMoves) {
			Card card = character.instance().card();
			CharacterStats stats = CharacterStats.of(character, owner, match.player().activeEvents(),
					match.opponent().activeEvents());
			List<Move.Attack> attacks = legalMoves.stream().filter(Move.Attack.class::isInstance)
					.map(Move.Attack.class::cast)
					.filter(attack -> owner == viewer && attack.attackerId() == character.instance().instanceId())
					.toList();
			List<TargetView> targets = attacks.stream().map(attack -> attack.targetId() == null
					? new TargetView("PLAYER", null, Match.Side.OPPONENT)
					: new TargetView("CHARACTER", attack.targetId(), null)).distinct().toList();
			return new BoardCharacterView(character.instance().instanceId(), card.id(), card.name().in(language),
					stats.attack(), stats.health(), character.damage(), !attacks.isEmpty(),
					AbilityView.of(card.ability(), language), card.attack(), card.health(), stats.keywords(), stats.trapped(),
					targets, card.cost(), card.faction());
		}

	}

	public record AbilityView(AbilityKeyword keyword, String text) {

		static AbilityView of(Ability ability, Language language) {
			return ability == null ? null
					: new AbilityView(ability.keyword(), ability.keyword().describe(ability.amount()).in(language));
		}

	}

	public record EffectView(com.example.itcardbrawl.game.EffectKind kind, EffectScope scope, int amount,
			String text) {

		static EffectView of(Effect effect, Language language) {
			return new EffectView(effect.kind(), effect.scope(), effect.amount(), effect.describe().in(language));
		}

	}

	public record TargetView(String kind, Integer instanceId, Match.Side side) {

		/** {@code side} is relative to {@code viewer}. */
		static TargetView of(Target target, Match.Side viewer) {
			return switch (target) {
				case Target.Character character -> new TargetView("CHARACTER", character.instanceId(), null);
				case Target.Player player -> new TargetView("PLAYER", null, player.side().relativeTo(viewer));
			};
		}

	}

	public record ActiveEventView(int instanceId, String cardId, String name, int turnsLeft,
			List<EffectView> effects, String targetName, int cost, String faction) {

		static List<ActiveEventView> listOf(Match match, Match.Side side, Language language) {
			return match.side(side).activeEvents().stream().map(event -> of(match, event, language)).toList();
		}

		static ActiveEventView of(Match match, ActiveEvent event, Language language) {
			Card card = event.instance().card();
			String targetName = event.targetId() == null ? null
					: java.util.stream.Stream.of(match.player(), match.opponent()).flatMap(player -> player.board().stream())
						.filter(character -> character.instance().instanceId() == event.targetId())
						.map(character -> character.instance().card().name().in(language)).findFirst().orElse(null);
			return new ActiveEventView(event.instance().instanceId(), card.id(), card.name().in(language),
					event.turnsLeft(), card.effects().stream().map(effect -> EffectView.of(effect, language)).toList(),
					targetName, card.cost(), card.faction());
		}

	}

	/**
	 * A card in a side's graveyard with its catalog content; {@code faction} is the card's own faction id
	 * (neutral cards report it). {@code attack}/{@code health}/{@code ability} are set for characters only,
	 * {@code duration}/{@code effects} for events only (the others are {@code null}, effects empty).
	 */
	public record GraveyardCardView(int instanceId, String cardId, String name, CardType type, int cost,
			String faction, Integer attack, Integer health, AbilityView ability, Integer duration,
			List<EffectView> effects, String text) {

		static List<GraveyardCardView> listOf(MatchSide side, Language language) {
			return side.graveyard().stream().map(instance -> of(instance, language)).toList();
		}

		static GraveyardCardView of(CardInstance instance, Language language) {
			Card card = instance.card();
			return new GraveyardCardView(instance.instanceId(), card.id(), card.name().in(language), card.type(),
					card.cost(), card.faction(), card.attack(), card.health(), AbilityView.of(card.ability(), language),
					card.duration(), card.effects() == null ? List.of() : card.effects().stream()
						.map(effect -> EffectView.of(effect, language)).toList(),
					card.text().in(language));
		}

	}

	/**
	 * A catalog card outside a match (no instance): everything {@code app-card} renders. Fields follow
	 * {@link GraveyardCardView}: {@code attack}/{@code health}/{@code ability} for characters only,
	 * {@code duration}/{@code effects} for events only (the others are {@code null}, effects empty).
	 */
	public record CardFaceView(String cardId, String name, CardType type, int cost, String faction, Integer attack,
			Integer health, AbilityView ability, Integer duration, List<EffectView> effects, String text) {

		public static CardFaceView of(Card card, Language language) {
			return new CardFaceView(card.id(), card.name().in(language), card.type(), card.cost(), card.faction(),
					card.attack(), card.health(), AbilityView.of(card.ability(), language), card.duration(),
					card.effects() == null ? List.of() : card.effects().stream()
						.map(effect -> EffectView.of(effect, language)).toList(),
					card.text().in(language));
		}

	}

	public record PlayedEventView(int instanceId, String name, List<EffectView> effects) {

		static PlayedEventView last(Match match, Match.Side side, Language language) {
			return match.log().reversed().stream().filter(MatchEvent.CardPlayed.class::isInstance)
					.map(MatchEvent.CardPlayed.class::cast).filter(event -> event.side() == side)
					.filter(event -> event.card().card().type() == CardType.EVENT).findFirst()
					.map(event -> new PlayedEventView(event.card().instanceId(), event.card().card().name().in(language),
							event.card().card().effects().stream().map(effect -> EffectView.of(effect, language)).toList()))
					.orElse(null);
		}

	}

	public record ResultView(Match.Side winner, MatchResult.EndReason reason) {

		/** {@code winner} is relative to {@code viewer}. */
		static ResultView of(MatchResult result, Match.Side viewer) {
			return result == null ? null : new ResultView(result.winner().relativeTo(viewer), result.reason());
		}

	}

	/** A log entry; {@code reason} distinguishes the reason for a computer move from the effects of moves. */
	public record LogEntryView(Match.Side side, String text, boolean reason) {

		/** {@code side} is relative to {@code viewer}. */
		static LogEntryView of(MatchEvent event, Match.Side viewer, MatchLogFormatter formatter, Language language) {
			return new LogEntryView(event.side() == null ? null : event.side().relativeTo(viewer),
					formatter.format(event, viewer, language),
					event instanceof MatchEvent.MoveExplained);
		}

	}

}
