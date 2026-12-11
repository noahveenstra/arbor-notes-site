// Copy and daily rotation match IPhoneHomeGreeting.swift at 1266d526.
(function (root) {
  const greetings = {
    earlyMorning: [
      ["Coffee first.", "☕", "Coffee, Arbor, and a little deep work. Pretty good start."],
      ["Before the day gets loud.", "🌅", "What do you want to give your attention to first?"],
      ["A blank page and a warm cup.", "☕", "What's the first thing worth getting down?"],
      ["It's still quiet out.", "🌄", "Put the good thought somewhere you can come back to it."],
      ["Up with the birds?", "🐦", "Give the first idea of the day a place to land."],
    ],
    morning: [
      ["Morning", "☀️", "What's worth doing before the day fills up?", true],
      ["A little room to think.", "🌤️", "Start with whatever's top of mind."],
      ["What's first today?", "🗒️", "Put one thing on the page and see what follows."],
      ["Still on the first cup?", "☕", "A few words will do."],
      ["Let's get a thought down.", "✍️", "What's something you want to remember by tonight?"],
    ],
    afternoon: [
      ["Hey", "🌤️", "What's taking up space in your head?", true],
      ["How's the day shaping up?", "🪴", "Jot down what's working or what's still tangled."],
      ["A quick pause.", "🌿", "What did you figure out since this morning?"],
      ["Ideas don't keep office hours.", "💡", "Save the one that just showed up."],
      ["Half the day, plenty of thoughts.", "💭", "Which one would you like to pick up later?"],
    ],
    evening: [
      ["One last thought?", "🌙", "Leave it here and pick it up tomorrow."],
      ["The day's winding down.", "🌆", "What do you want to take with you from today?"],
      ["Still on your mind?", "💭", "Get it down while the details are fresh."],
      ["A note for tomorrow.", "✨", "Give yourself an easy place to start."],
      ["That's a day.", "🌙", "Write down one thing you want to remember."],
    ],
    meeting: [
      ["A page for meeting notes.", "📝", "What got decided? What's still open?"],
      ["What's on the agenda?", "🗒️", "Put the questions you want answered where you can see them."],
      ["Keep the decisions handy.", "📌", "Capture what changed and who has the next step."],
      ["A few notes for the follow-up.", "✍️", "What should everyone remember when they leave?"],
      ["Let's get it down.", "📝", "Start with the point you don't want to lose."],
    ],
  };

  function select(date, displayName, meetingDates = []) {
    const hour = date.getHours();
    const startOfToday = new Date(date);
    startOfToday.setHours(0, 0, 0, 0);
    const matchingDays = new Set(meetingDates
      .filter(meeting => meeting < startOfToday && meeting.getDay() === date.getDay() &&
        Math.abs(meeting.getHours() - hour) <= 1)
      .map(meeting => meeting.toDateString()));
    const context = matchingDays.size >= 2 ? "meeting"
      : hour >= 5 && hour < 9 ? "earlyMorning"
      : hour >= 9 && hour < 12 ? "morning"
      : hour >= 12 && hour < 18 ? "afternoon" : "evening";
    // Calculate a day ordinal from local calendar fields without DST offsets.
    // 0001-01-01 is day 1, matching Foundation's Gregorian calendar.
    const calendarDay = new Date(0);
    calendarDay.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate());
    const ordinal = calendarDay.getTime() / 86400000 + 719163;
    const pairs = greetings[context];
    const [headline, emoji, prompt, usesName] = pairs[ordinal % pairs.length];
    const name = String(displayName || "").trim();
    const greeting = headline + (usesName ? (name ? ", " + name + "." : ".") : "") + " " + emoji;
    return { greeting, prompt };
  }

  root.ArborHomeGreeting = { select };
})(globalThis);
