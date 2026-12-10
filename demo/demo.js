(() => {
  const lessons = [
    "asdf jklö ää ÖÖ\nNäppis toimii.",
    "Ääkköset, isot kirjaimet ja numerot: 123.",
    "Viimeinen harjoitus."
  ];
  const root = document.querySelector("main");
  const source = document.getElementById("source");
  const typing = document.getElementById("typing");
  const result = document.getElementById("result");
  const next = document.getElementById("next");
  let lesson = 0;
  let trustedKeypresses = 0;
  let untrustedKeypresses = 0;
  let errors = 0;
  const completed = [];

  function draw() {
    const count = Array.from(typing.value).length;
    source.replaceChildren(...Array.from(lessons[lesson]).map((char, index) => {
      const span = document.createElement("span");
      span.textContent = char;
      span.className = index < count ? "typed" : index === count ? "current" : "";
      return span;
    }));
  }

  typing.addEventListener("keypress", (event) => {
    if (event.isTrusted) trustedKeypresses++; else untrustedKeypresses++;
  });
  typing.addEventListener("input", () => {
    if (!lessons[lesson].startsWith(typing.value)) {
      errors++;
      result.textContent = "Väärä merkki";
      return;
    }
    draw();
    const count = Array.from(typing.value).length;
    result.textContent = `${count} merkkiä`;
    if (typing.value === lessons[lesson]) {
      completed.push(lesson);
      typing.disabled = true;
      const last = lesson === lessons.length - 1;
      root.dataset.naComplete = String(last);
      result.textContent = last ? "Kaikki harjoitukset valmiit" : "Harjoitus valmis";
      next.hidden = last;
    }
  });
  next.addEventListener("click", () => {
    if (!typing.disabled || lesson >= lessons.length - 1) return;
    lesson++;
    root.dataset.naExerciseId = String(lesson);
    document.getElementById("exercise-count").textContent = `${lesson + 1} / ${lessons.length}`;
    typing.value = ""; typing.disabled = false; next.hidden = true;
    result.textContent = "0 merkkiä";
    draw();
    typing.focus();
  });
  // This fixture-only accessor is for integration tests, never a site adapter.
  window.demoResult = () => ({lesson, trustedKeypresses, untrustedKeypresses, errors, completed, text: typing.value});
  draw();
})();
