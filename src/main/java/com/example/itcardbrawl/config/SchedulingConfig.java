package com.example.itcardbrawl.config;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.SchedulingConfigurer;
import org.springframework.scheduling.concurrent.ThreadPoolTaskScheduler;
import org.springframework.scheduling.config.ScheduledTaskRegistrar;

/**
 * Turns on {@code @Scheduled} tasks (the turn deadline sweep, {@code game.TurnDeadlineSweeper}) unless
 * {@code itcardbrawl.deadline-sweep.enabled=false} (tests, which call the sweep directly against a fixed clock).
 *
 * <p>The tasks get their own single-thread scheduler. It is deliberately not a bean: the STOMP broker registers its own
 * {@code TaskScheduler} bean, and a second one would make by-type lookups of either ambiguous.
 */
@Configuration
@EnableScheduling
@ConditionalOnProperty(name = "itcardbrawl.deadline-sweep.enabled", havingValue = "true", matchIfMissing = true)
public class SchedulingConfig implements SchedulingConfigurer {

	@Override
	public void configureTasks(ScheduledTaskRegistrar registrar) {
		ThreadPoolTaskScheduler scheduler = new ThreadPoolTaskScheduler();
		scheduler.setPoolSize(1);
		scheduler.setThreadNamePrefix("deadline-sweep-");
		// A daemon thread never keeps the JVM alive after the context closes (the registrar cancels the task).
		scheduler.setDaemon(true);
		scheduler.initialize();
		registrar.setTaskScheduler(scheduler);
	}

}
