package com.example.itcardbrawl.api;

import java.util.List;

import com.example.itcardbrawl.game.DeckProblem;

/**
 * A deck error as the SPA gets it: {@code code} is stable (the SPA maps it and the {@code problems} to its own text),
 * {@code message} is Polish runtime text for logs and debugging, {@code problems} lists the deck rule problems (empty
 * when the error is not about the deck's content).
 */
public record DeckErrorView(String code, String message, List<DeckProblem> problems) {
}
