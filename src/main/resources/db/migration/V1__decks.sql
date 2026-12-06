-- Player decks (deck-builder). Card and faction ids are not foreign keys: the catalog lives in
-- src/main/resources/game/factions.json, and a deck that no longer fits it is reported as invalid.
-- Migrations are expand-only: a rollback swaps only the app image, so never drop or rename what
-- the previous image reads.

-- One row per player who has decks; created when their starter decks are seeded. Deck writes lock
-- this row (SELECT ... FOR UPDATE) to serialize a player's check-then-act rules.
create table deck_owners (
	player_key text primary key,
	seeded_at timestamptz not null
);

create table decks (
	id uuid primary key,
	player_key text not null references deck_owners (player_key),
	name varchar(40) not null,
	faction_id text not null,
	created_at timestamptz not null,
	updated_at timestamptz not null
);

-- Deck names are unique per player, case-insensitively; also serves the per-player lookups.
create unique index decks_player_key_name_uq on decks (player_key, lower(name));

create table deck_cards (
	deck_id uuid not null references decks (id) on delete cascade,
	card_id text not null,
	copies smallint not null check (copies between 1 and 2),
	primary key (deck_id, card_id)
);
