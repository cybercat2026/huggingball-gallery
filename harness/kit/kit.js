// HuggingBall Studio kit: helpers injected into every generated page as window.hb.
// Pairs with kit.css; the maker's reference is prompts/ai/tasks/maker-kit.md.
(() => {
  if (window.hb) return;
  const root = document.documentElement;
  const reduced = () =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const sdk = () => window.huggingball;

  const token = (name, fallback) =>
    getComputedStyle(root).getPropertyValue(name).trim() || fallback;
  const palette = () => [
    token("--hb-accent", "#f6c56f"),
    token("--hb-accent-2", "#ff8a7a"),
    token("--hb-text", "#ffffff"),
  ];

  // ── Runtime ───────────────────────────────────────────────────────────────
  const store = {
    async get(key, fallback) {
      try {
        const value = await sdk()?.storage.get(key);
        return value === undefined || value === null ? fallback : value;
      } catch {
        return fallback;
      }
    },
    async set(key, value) {
      try {
        await sdk()?.storage.set(key, value);
        return true;
      } catch {
        return false;
      }
    },
    async remove(key) {
      try {
        await sdk()?.storage.remove(key);
      } catch {
        /* the page keeps working without saved state */
      }
    },
  };
  const say = (text) =>
    sdk()
      ?.say(text)
      .catch(() => {}) ?? Promise.resolve();
  const look = async (item) => {
    try {
      return await sdk()?.look(item);
    } catch {
      return undefined;
    }
  };

  let started = false;
  const ready = async (restore) => {
    if (started) return;
    started = true;
    try {
      sdk()?.init();
    } catch {
      /* already initialized */
    }
    try {
      await restore?.();
    } catch (error) {
      console.warn("Restoring saved state failed", error);
    }
    try {
      sdk()?.ready();
    } catch {
      /* preview without a host */
    }
    autoEnter();
  };

  // ── Gallery pieces ────────────────────────────────────────────────────────
  // A gallery piece's slots arrive as JSON in #hb-piece, filled by the host and the companion.
  let slots;
  const piece = (defaults = {}) => {
    if (slots === undefined) {
      try {
        slots = JSON.parse(
          document.getElementById("hb-piece")?.textContent || "{}",
        );
      } catch {
        slots = {};
      }
    }
    const merged = { ...defaults };
    for (const [key, value] of Object.entries(slots))
      if (value !== null && value !== undefined && value !== "")
        merged[key] = value;
    return merged;
  };
  // Picks the user's language from a table of copy: { en: {...}, "zh-CN": {...} }.
  const local = (table) => {
    const lang =
      piece().lang || root.getAttribute("lang") || navigator.language || "en";
    return (
      table[lang] ?? table[lang.split("-")[0]] ?? table.en ?? Object.values(table)[0]
    );
  };

  // ── Feedback ──────────────────────────────────────────────────────────────
  let toastHost;
  const toast = (text, { duration = 2200 } = {}) => {
    if (!toastHost) {
      toastHost = document.createElement("div");
      toastHost.className = "hb-toast-host";
      toastHost.setAttribute("role", "status");
      document.body.append(toastHost);
    }
    const item = document.createElement("div");
    item.className = "hb-toast";
    item.textContent = text;
    toastHost.append(item);
    setTimeout(() => {
      item.setAttribute("data-leaving", "");
      setTimeout(() => item.remove(), 280);
    }, duration);
  };

  let audio;
  const NOTES = {
    tap: [[880, 0, 0.06]],
    success: [
      [660, 0, 0.14],
      [990, 0.09, 0.22],
    ],
    magic: [
      [784, 0, 0.5],
      [988, 0.08, 0.5],
      [1175, 0.16, 0.5],
      [1568, 0.24, 0.7],
    ],
    fanfare: [
      [523, 0, 0.18],
      [659, 0.12, 0.18],
      [784, 0.24, 0.18],
      [1047, 0.38, 0.6],
    ],
  };
  // A soft bell. Browsers allow audio only after a user gesture.
  const chime = (kind = "success", volume = 0.18) => {
    try {
      audio ||= new AudioContext();
      if (audio.state === "suspended") void audio.resume();
      const now = audio.currentTime;
      for (const [frequency, at, length] of NOTES[kind] ?? NOTES.success) {
        const gain = audio.createGain();
        gain.gain.setValueAtTime(0, now + at);
        gain.gain.linearRampToValueAtTime(volume, now + at + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + at + length);
        gain.connect(audio.destination);
        for (const [type, ratio, share] of [
          ["sine", 1, 1],
          ["triangle", 2, 0.25],
        ]) {
          const tone = audio.createOscillator();
          const mix = audio.createGain();
          tone.type = type;
          tone.frequency.value = frequency * ratio;
          mix.gain.value = share;
          tone.connect(mix).connect(gain);
          tone.start(now + at);
          tone.stop(now + at + length + 0.05);
        }
      }
    } catch {
      /* no audio device */
    }
  };

  // ── Celebration ───────────────────────────────────────────────────────────
  // Confetti, fireworks or a star shower on one shared canvas; no network.
  const celebrate = ({
    kind = "confetti",
    colors = palette(),
    origin = { x: 0.5, y: 0.6 },
    count,
  } = {}) => {
    if (reduced()) return Promise.resolve();
    const canvas = document.createElement("canvas");
    canvas.className = "hb-confetti";
    document.body.append(canvas);
    const context = canvas.getContext("2d");
    const ratio = window.devicePixelRatio || 1;
    const width = (canvas.width = innerWidth * ratio);
    const height = (canvas.height = innerHeight * ratio);
    const pick = () => colors[Math.floor(Math.random() * colors.length)];
    const particles = [];
    const burst = (x, y, amount, speed, spread = Math.PI * 2, angle = 0) => {
      for (let index = 0; index < amount; index += 1) {
        const direction = angle + (Math.random() - 0.5) * spread;
        const velocity = speed * (0.45 + Math.random() * 0.75) * ratio;
        particles.push({
          x,
          y,
          vx: Math.cos(direction) * velocity,
          vy: Math.sin(direction) * velocity,
          life: 1,
          decay: 0.006 + Math.random() * 0.01,
          size:
            (kind === "confetti"
              ? 5 + Math.random() * 6
              : 1.6 + Math.random() * 2.2) * ratio,
          spin: Math.random() * Math.PI,
          turn: (Math.random() - 0.5) * 0.3,
          color: pick(),
        });
      }
    };
    const launches = [];
    if (kind === "fireworks") {
      for (let index = 0; index < (count ?? 6); index += 1)
        launches.push({
          at: index * 340 + Math.random() * 200,
          x: width * (0.15 + Math.random() * 0.7),
          y: height * (0.15 + Math.random() * 0.35),
        });
    } else if (kind === "stars") {
      for (let index = 0; index < (count ?? 90); index += 1)
        particles.push({
          x: Math.random() * width,
          y: -Math.random() * height * 0.6,
          vx: (Math.random() - 0.5) * ratio,
          vy: (1.5 + Math.random() * 2.5) * ratio,
          life: 1,
          decay: 0.002 + Math.random() * 0.003,
          size: (1.4 + Math.random() * 2.6) * ratio,
          spin: 0,
          turn: 0,
          color: pick(),
        });
    } else {
      const x = origin.x * width;
      const y = origin.y * height;
      burst(x, y, (count ?? 160) / 2, 16, Math.PI / 2.4, -Math.PI / 2 - 0.5);
      burst(x, y, (count ?? 160) / 2, 16, Math.PI / 2.4, -Math.PI / 2 + 0.5);
    }
    const start = performance.now();
    return new Promise((resolve) => {
      const frame = (time) => {
        const elapsed = time - start;
        while (launches.length && launches[0].at <= elapsed) {
          const launch = launches.shift();
          burst(launch.x, launch.y, 70, 7);
        }
        context.clearRect(0, 0, width, height);
        for (const particle of particles) {
          if (kind === "confetti") {
            particle.vx *= 0.985;
            particle.vy = particle.vy * 0.985 + 0.32 * ratio;
          } else if (kind === "fireworks") {
            particle.vx *= 0.97;
            particle.vy = particle.vy * 0.97 + 0.06 * ratio;
          }
          particle.x += particle.vx;
          particle.y += particle.vy;
          particle.spin += particle.turn;
          particle.life -= particle.decay;
          if (particle.life <= 0) continue;
          context.globalAlpha = Math.min(1, particle.life * 1.6);
          context.fillStyle = particle.color;
          if (kind === "confetti") {
            context.save();
            context.translate(particle.x, particle.y);
            context.rotate(particle.spin);
            context.fillRect(
              -particle.size / 2,
              -particle.size / 4,
              particle.size,
              particle.size / 2,
            );
            context.restore();
          } else {
            context.shadowColor = particle.color;
            context.shadowBlur = 12 * ratio;
            context.beginPath();
            context.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
            context.fill();
            context.shadowBlur = 0;
          }
        }
        for (let index = particles.length - 1; index >= 0; index -= 1)
          if (particles[index].life <= 0 || particles[index].y > height + 40)
            particles.splice(index, 1);
        if (particles.length || launches.length) requestAnimationFrame(frame);
        else {
          canvas.remove();
          resolve();
        }
      };
      requestAnimationFrame(frame);
    });
  };

  // ── Motion ────────────────────────────────────────────────────────────────
  const stagger = (container, delay = 0) => {
    if (!container) return;
    [...container.children].forEach((child, index) =>
      child.style.setProperty("--i", String(index)),
    );
    container.style.setProperty("--hb-delay", `${delay}ms`);
    container.classList.add("hb-enter");
    requestAnimationFrame(() => container.classList.add("hb-entered"));
  };
  // Entrances play once the page is ready; content behind a curtain waits for the reveal.
  const autoEnter = (released = false) => {
    if (
      !released &&
      document.querySelector("[data-hb-curtain]:not([data-open])")
    )
      return;
    document
      .querySelectorAll(".hb-enter:not(.hb-entered)")
      .forEach((container) => stagger(container));
  };

  const countUp = (element, to, options = {}) => {
    const {
      from = 0,
      duration = 1400,
      decimals = 0,
      locale = root.lang || undefined,
    } = options;
    if (!element) return Promise.resolve();
    const format = (value) =>
      value.toLocaleString(locale, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      });
    if (reduced()) {
      element.textContent = format(to);
      return Promise.resolve();
    }
    const start = performance.now();
    return new Promise((resolve) => {
      const frame = (time) => {
        const progress = Math.min(1, (time - start) / duration);
        const eased = 1 - Math.pow(1 - progress, 4);
        element.textContent = format(from + (to - from) * eased);
        if (progress < 1) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
  };

  const typewrite = (element, text, { speed = 38 } = {}) => {
    if (!element) return Promise.resolve();
    if (reduced()) {
      element.textContent = text;
      return Promise.resolve();
    }
    element.textContent = "";
    const characters = [...text];
    return new Promise((resolve) => {
      let index = 0;
      const step = () => {
        element.textContent += characters[index] ?? "";
        index += 1;
        if (index < characters.length)
          setTimeout(
            step,
            /[,，.。!！?？、]/.test(characters[index - 1]) ? speed * 6 : speed,
          );
        else resolve();
      };
      step();
    });
  };

  // ── Components ────────────────────────────────────────────────────────────
  // Tabs: <div class="hb-tabs" data-hb-tabs> <button class="hb-tab" data-tab="a">…</button> …
  // panels: <section data-hb-panel="a">…</section>.
  const tabs = (container, onChange) => {
    if (!container || container.hbTabs) return container?.hbTabs;
    const buttons = [...container.querySelectorAll(".hb-tab")];
    const indicator = document.createElement("span");
    indicator.className = "hb-tabs__indicator";
    container.prepend(indicator);
    container.setAttribute("role", "tablist");
    const select = (name, quiet) => {
      for (const button of buttons) {
        const on = button.dataset.tab === name;
        button.setAttribute("role", "tab");
        button.setAttribute("aria-selected", String(on));
        button.tabIndex = on ? 0 : -1;
        if (on) {
          indicator.style.width = `${button.offsetWidth}px`;
          indicator.style.transform = `translateX(${button.offsetLeft}px)`;
        }
      }
      document.querySelectorAll("[data-hb-panel]").forEach((panel) => {
        if (
          buttons.some((button) => button.dataset.tab === panel.dataset.hbPanel)
        )
          panel.hidden = panel.dataset.hbPanel !== name;
      });
      if (!quiet) onChange?.(name);
      container.dispatchEvent(new CustomEvent("hb:tab", { detail: name }));
    };
    container.addEventListener("click", (event) => {
      const button = event.target.closest(".hb-tab");
      if (button) select(button.dataset.tab);
    });
    container.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
      const current = buttons.findIndex(
        (button) => button.getAttribute("aria-selected") === "true",
      );
      const next =
        buttons[
          (current + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) %
            buttons.length
        ];
      next.focus();
      select(next.dataset.tab);
    });
    const initial =
      buttons.find(
        (button) => button.getAttribute("aria-selected") === "true",
      ) ?? buttons[0];
    if (initial) requestAnimationFrame(() => select(initial.dataset.tab, true));
    new ResizeObserver(() => {
      const active = buttons.find(
        (button) => button.getAttribute("aria-selected") === "true",
      );
      if (active) {
        indicator.style.width = `${active.offsetWidth}px`;
        indicator.style.transform = `translateX(${active.offsetLeft}px)`;
      }
    }).observe(container);
    container.hbTabs = { select };
    return container.hbTabs;
  };

  // Ring: <div class="hb-ring" data-hb-ring="0.72" data-size="140" data-stroke="12"></div>.
  const ring = (element, value) => {
    if (!element) return;
    const size = Number(element.dataset.size || 140);
    const stroke = Number(element.dataset.stroke || 12);
    const radius = (size - stroke) / 2;
    const length = 2 * Math.PI * radius;
    let arc = element.querySelector("circle[data-arc]");
    if (!arc) {
      const label = element.innerHTML;
      element.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${radius}" stroke="var(--hb-surface-3)" stroke-width="${stroke}"/><circle data-arc cx="${size / 2}" cy="${size / 2}" r="${radius}" stroke="var(--hb-accent)" stroke-width="${stroke}" stroke-dasharray="${length}" stroke-dashoffset="${length}"/></svg><div class="hb-ring__label">${label}</div>`;
      arc = element.querySelector("circle[data-arc]");
    }
    const clamped = Math.max(0, Math.min(1, Number(value)));
    requestAnimationFrame(() =>
      arc.setAttribute("stroke-dashoffset", String(length * (1 - clamped))),
    );
  };

  // Curtain: <div class="hb-curtain" data-hb-curtain>…<button data-hb-open>…</button></div>.
  const reveal = async (
    curtain,
    { kind = "confetti", sound = "magic" } = {},
  ) => {
    if (!curtain || curtain.hasAttribute("data-open")) return;
    curtain.setAttribute("data-open", "");
    if (sound) chime(sound);
    document.dispatchEvent(new CustomEvent("hb:reveal"));
    setTimeout(() => {
      autoEnter(true);
      if (kind) void celebrate({ kind });
    }, 280);
    setTimeout(() => curtain.remove(), 1000);
  };

  const wire = () => {
    document
      .querySelectorAll("[data-hb-tabs]")
      .forEach((container) => tabs(container));
    document
      .querySelectorAll("[data-hb-ring]")
      .forEach((element) => ring(element, element.dataset.hbRing));
    document.querySelectorAll("[data-hb-curtain]").forEach((curtain) => {
      curtain.addEventListener("click", (event) => {
        if (
          event.target.closest("[data-hb-open]") ||
          curtain.dataset.hbCurtain === "tap"
        )
          void reveal(curtain, {
            kind: curtain.dataset.hbCelebrate || "confetti",
          });
      });
    });
    if (started) autoEnter();
  };
  document.addEventListener("click", (event) => {
    const check = event.target.closest(".hb-check");
    if (check) {
      const on = check.getAttribute("aria-checked") !== "true";
      check.setAttribute("aria-checked", String(on));
      if (on) chime("tap", 0.12);
      check.dispatchEvent(
        new CustomEvent("hb:change", { bubbles: true, detail: on }),
      );
    }
    const chip = event.target.closest(".hb-chip[aria-pressed]");
    if (chip) {
      const group = chip.closest("[data-hb-choice]");
      if (group)
        group
          .querySelectorAll(".hb-chip[aria-pressed]")
          .forEach((other) =>
            other.setAttribute("aria-pressed", String(other === chip)),
          );
      else
        chip.setAttribute(
          "aria-pressed",
          String(chip.getAttribute("aria-pressed") !== "true"),
        );
      chip.dispatchEvent(
        new CustomEvent("hb:change", {
          bubbles: true,
          detail: chip.dataset.value,
        }),
      );
    }
  });
  document.addEventListener("keydown", (event) => {
    const check = event.target.closest?.(".hb-check");
    if (check && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      check.click();
    }
  });
  if (document.readyState === "loading")
    document.addEventListener("DOMContentLoaded", wire);
  else wire();

  window.hb = {
    ready,
    store,
    piece,
    local,
    say,
    look,
    toast,
    chime,
    celebrate,
    stagger,
    countUp,
    typewrite,
    tabs,
    ring,
    reveal,
    token,
    reduced,
    enter: () => autoEnter(true),
  };
})();
