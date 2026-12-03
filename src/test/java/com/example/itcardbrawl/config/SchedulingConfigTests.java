package com.example.itcardbrawl.config;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.List;

import com.example.itcardbrawl.game.TurnDeadlineSweeper;

import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import org.springframework.scheduling.config.ScheduledTask;
import org.springframework.scheduling.config.ScheduledTaskHolder;

/** The deadline sweep runs on a schedule unless {@code itcardbrawl.deadline-sweep.enabled=false} (the test default). */
class SchedulingConfigTests {

	@Nested
	@SpringBootTest(properties = "itcardbrawl.deadline-sweep.enabled=true")
	class Enabled {

		@Autowired
		private ApplicationContext context;

		@Test
		void sweepIsScheduled() {
			List<ScheduledTask> tasks = context.getBeansOfType(ScheduledTaskHolder.class).values().stream()
				.flatMap(holder -> holder.getScheduledTasks().stream()).toList();

			// The task's description is the scheduled method's qualified name.
			assertThat(tasks).as("sweep zaplanowany cyklicznie").map(ScheduledTask::toString)
				.contains(TurnDeadlineSweeper.class.getName() + ".sweep");
		}

	}

	@Nested
	@SpringBootTest
	class DisabledInTests {

		@Autowired
		private ApplicationContext context;

		@Test
		void sweepIsNotScheduled() {
			assertThat(context.getBeansOfType(SchedulingConfig.class)).as("testy wywoluja sweep recznie").isEmpty();
			assertThat(context.getBeansOfType(TurnDeadlineSweeper.class)).hasSize(1);
		}

	}

}
