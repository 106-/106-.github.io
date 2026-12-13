// 泡沫 — Underworld Rez Simulator (106-, 9db2e92) の Full film

(function () {
  "use strict";

  const FILM_FPS = 25;

  const highlights = [
    4.76, 27.15, 41.45, 98.64, 137.05, 151.74, 199.81, 254.1, 289.07, 309.76,
    318.32, 332.52, 393.17, 439.68, 519.04, 541.48, 554.8, 575.88,
  ];

  const { abs, cos, exp, max, min, sin, sqrt } = Math;

  function startBackground() {
    const canvas = document.getElementById("canvas");
    document.body.insertAdjacentHTML(
      "beforeend",
      `<a id="foam-credit"
          href="https://www.youtube.com/watch?v=F6Y7lcvubhU"
          target="_blank" rel="noopener noreferrer"
          aria-label="Inspired by Underworld - Rez (opens YouTube in a new tab)"
          title="Open on YouTube">
        <span><small>Inspired by</small> Underworld - Rez</span>
        <svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16"
             fill="none" stroke="currentColor" stroke-width="2">
          <path d="M3 13 13 3M4 3h9v9" />
        </svg>
      </a>`,
    );

    const flow = createFlow(
      canvas.getContext("2d", { alpha: false }),
      createSettings(),
    );
    let exposure = 0;
    let carry = 0;

    // 元のプレイヤーと同じ解像度の上限で開始し、描画が重ければ下げる。
    let pixelBudget = 1320000;
    let frameCost = 8;
    let sampleFrames = 0;
    let lastTime = null;

    function resize() {
      const { innerWidth, innerHeight, devicePixelRatio } = window;
      const scale = Math.min(
        devicePixelRatio || 1,
        Math.sqrt(pixelBudget / (innerWidth * innerHeight)),
      );
      canvas.width = Math.max(2, Math.round(innerWidth * scale));
      canvas.height = Math.max(2, Math.round(innerHeight * scale));
      flow.resize(canvas.width, canvas.height);
    }

    function animate(now) {
      requestAnimationFrame(animate);
      if (document.hidden) return;

      const elapsed =
        lastTime === null ? 0 : Math.min((now - lastTime) / 1000, 0.16);
      lastTime = now;
      const start = performance.now();
      // Full film の 25 Hz で描画し、物理計算は元の 1/144 秒刻みで進める。
      exposure += elapsed;
      const advance = Math.floor((exposure + 1e-9) * FILM_FPS) / FILM_FPS;
      if (advance <= 0) return;

      exposure = Math.max(0, exposure - advance);
      carry += advance;
      while (carry + 1e-10 >= DT) {
        flow.step();
        carry -= DT;
      }

      if (++sampleFrames >= 90) {
        if (frameCost > 18 && pixelBudget > 480000) {
          pixelBudget = Math.max(480000, pixelBudget * 0.78);
          resize();
        }
        sampleFrames = 0;
      }
      flow.draw();
      frameCost = 0.945 * frameCost + 0.055 * (performance.now() - start);
    }

    window.addEventListener("resize", () => {
      resize();
      flow.draw();
    });
    document.addEventListener("visibilitychange", () => {
      lastTime = null;
    });

    // ページを開いたときだけ、見どころから開始位置を選ぶ。
    resize();
    flow.seek(highlights[Math.floor(Math.random() * highlights.length)]);
    flow.draw();
    requestAnimationFrame(animate);
  }

  // All solvers advance by the same fixed timestep, in seconds.
  const DT = 1 / 144;
  const TAU = Math.PI * 2;

  function clamp(value, low = 0, high = 1) {
    return Math.max(low, Math.min(high, value));
  }

  function mix(a, b, fraction) {
    return a + (b - a) * fraction;
  }

  // Reversed bounds give a smooth falloff.
  function ramp(start, end, value) {
    const u = clamp((value - start) / (end - start));
    return u * u * (3 - 2 * u);
  }

  // Shared by the full film and the live generator. Each flow owns its clocks,
  // fluid grid and random streams independently of these controls.
  function createSettings() {
    return {
      mode: 0,
      polarity: -1, // Follow the film's light/dark cycle.
      tensionFactor: 1,
      viscFactor: 1,
      forceFactor: 1,
      density: 1,
    };
  }

  // ── シーンの進行と流量 ──

  // One independent simulation per playback context. Coordinates are measured
  // in lens units at z=1, y points down, and time is measured in seconds.
  function createFlow(ctx, settings) {
    const state = {
      width: 1.55,
      height: 1,
      time: 0,
      playhead: 0,
      cycle: 0,
      movement: "",
      elapsed: 0,
      baseLoad: 0,
      scaleCue: 0,
      flux: 0,
      pressure: 1,
      largeScale: false,
      spray: 0,
    };
    const surface = createSurface(ctx);
    const random = createRandom();
    const drive = createDrive(state, settings, random);
    const liquid = createLiquid(state, drive);
    const bubbles = createBubbles({ state, settings, liquid, random });
    const emitter = createEmitter({
      state,
      settings,
      random,
      drive,
      liquid,
      bubbles,
    });
    const sheets = createSheets({ state, settings, random, liquid, bubbles });
    const junction = createJunction(state, random, liquid);
    const membranes = createMembranes({ state, settings, liquid, drive });
    const raft = createRaft({ state, settings, random, liquid });
    const spray = createSpray({ state, settings, random, liquid });
    const froth = createFroth({ state, settings, random, liquid, drive });
    const director = createDirector({
      state,
      settings,
      random,
      drive,
      onTransition,
    });

    function resize(width, height) {
      surface.resize(width, height);
      state.width = width / surface.scale;
      state.height = height / surface.scale;
    }

    function onTransition(name, previous, duration) {
      const carried = bubbles.drops.length;
      if (name === "raft") {
        raft.start(duration);
      }
      if (name === "pair") {
        liquid.reset(drive.pairInflow());
      }
      if (name === "fork") {
        junction.start(duration);
      }
      if (name === "fold" || name === "slant") {
        sheets.startFold();
      }
      const reverse = name === "turn" || name === "rain";
      if (reverse) {
        liquid.reset();
      }
      emitter.prime(name);

      // Keep freshly emitted bubbles alive when fading the previous scene.
      const cut = state.largeScale || name === "hush" || name === "black";
      if (
        previous &&
        (cut || previous === "fold" || previous === "foam" || reverse)
      ) {
        bubbles.fadePrevious(carried, name === "turn");
      }
    }

    function stepMembranes() {
      junction.step(DT);
      // A second membrane may pass behind a three-way junction.
      const overlap =
        state.movement === "fork" && Math.cos(director.startedAt) > 0.12;
      const earlyRain =
        state.movement === "rain" && state.playhead < 57 && !settings.mode;
      const style = earlyRain
        ? membraneStyles.column
        : membraneStyles[state.movement];
      if (overlap) {
        membranes.step(DT, 0.93, "ring", state.elapsed);
      } else {
        membranes.step(DT, style ? 1 : 0, style, state.elapsed);
      }
    }

    // The grid consumes last step's reaction forces. Bubbles and films sample
    // the new field, then deposit their reactions for the next step.
    function step() {
      state.time += DT;
      director.step(DT);
      liquid.advance(DT);
      emitter.step(DT);
      stepMembranes();
      sheets.step(DT);
      raft.step(DT);
      spray.step(DT);
      bubbles.step(DT);
      froth.step(DT);
    }

    function seek(seconds) {
      const target = clamp(seconds, 0, totalTime - 0.002);
      // Rebuild the inlet history before the first surge at 05:10.
      const preroll =
        target > 306.86 && target < 309.96
          ? Math.ceil((target - 305.86) / DT)
          : 143;
      state.time = target - preroll * DT;
      random.reset(target);
      director.reset();
      bubbles.reset();
      emitter.reset();
      sheets.reset();
      junction.reset();
      raft.reset();
      spray.reset();
      liquid.reset();
      froth.reset();
      drive.reset();
      membranes.reset();
      for (let i = 0; i < preroll; i++) {
        step();
      }
      if (!settings.mode) {
        state.playhead = target;
      }
      if (target === 0) {
        state.time = 0;
      }
    }

    function draw() {
      const negative =
        settings.polarity === -1 ? state.cycle % 2 : settings.polarity;
      surface.ink.fill(0);
      drawSheets(surface, sheets.fronts);
      if (junction.cell?.a > 0.001) {
        drawJunction(surface, junction.cell, state.time);
      }
      membranes.draw(surface);
      raft.draw(surface);
      spray.draw(surface);
      drawBubbles(surface, bubbles.drops, state);
      froth.draw(surface);
      develop(surface, state.time, negative);
      membranes.post(surface, negative);
      ctx.putImageData(surface.frame, 0, 0);
    }

    // Diagnostics are live references, so callers can sample without copying
    // the liquid and membrane arrays on every animation frame.
    function inspect() {
      return {
        t: state.time,
        width: state.width,
        height: state.height,
        movement: state.movement,
        section: director.section,
        cycle: state.cycle,
        drops: bubbles.drops,
        cell: junction.cell,
        fronts: sheets.fronts,
        membranes: membranes.inspect(),
      };
    }

    return {
      step,
      seek,
      draw,
      resize,
      inspect,
      get playhead() {
        return state.playhead;
      },
      get cycle() {
        return state.cycle;
      },
    };
  }

  const groups = [
    [],
    ["jet", "mix", "drift", "beads", "turn", "spout", "rain", "needle"],
    ["cloud", "slant", "fold", "mix", "mist", "foam"],
    ["ring", "column", "fork", "wall", "raft", "tide", "pair", "pool"],
    [
      "beads",
      "column",
      "slant",
      "cloud",
      "hush",
      "drift",
      "turn",
      "pair",
      "wall",
      "rain",
      "spout",
      "needle",
      "mix",
      "fold",
      "foam",
      "fork",
      "ring",
      "tide",
      "raft",
      "mist",
      "jet",
    ],
  ];
  const liveDuration = {
    turn: 0.88,
    pair: 0.74,
    raft: 1.4,
    rain: 1.18,
    foam: 1.65,
    hush: 0.96,
    pool: 8,
  };
  const liveLoad = {
    cloud: 85,
    foam: 120,
    mist: 42,
    fold: 19,
    slant: 33,
    turn: 10,
    drift: 6,
    rain: 13,
    spout: 22,
    jet: 21,
    mix: 27,
    needle: 9,
    beads: 15,
  };
  const loadGain = {
    jet: 1.47,
    beads: 1.62,
    spout: 1.51,
    mist: 1.7,
    slant: 1.68,
    mix: 1.54,
    drift: 1.83,
    needle: 1.49,
  };
  const agitationByScene = {
    cloud: 1.1,
    foam: 1.1,
    slant: 0.85,
    fold: 0.85,
    needle: 0.46,
  };
  const membraneStyles = {
    ring: "ring",
    column: "column",
    tide: "column",
    wall: "wall",
    pool: "pool",
    pair: "pair",
  };

  function targetLoad(name, baseLoad, coarse) {
    if (coarse || name === "black") {
      return 0;
    }
    if (name === "hush") {
      return Math.min(2, baseLoad * 0.89);
    }
    if (name === "turn") {
      return 1;
    }
    if (name === "rain") {
      return baseLoad * 0.73;
    }
    if (name === "fold") {
      return Math.min(baseLoad * 1.12, 38);
    }
    if (name === "cloud" || name === "foam") {
      return Math.max(48, baseLoad * 1.32);
    }
    return baseLoad * (loadGain[name] ?? 1);
  }

  // The director selects the movement and interpolates the three driving signals.
  // It never assigns positions or velocities to individual bubbles.
  function createDirector({ state, settings, random, drive, onTransition }) {
    const { between, next } = random;
    let previousMode, section, startedAt, endsAt, rapid;
    let pump, pumpVelocity, noise, noiseTime;
    let bag = [];

    function reset() {
      previousMode = section = -1;
      state.movement = "";
      state.flux = state.spray = 0;
      state.pressure = 1;
      state.largeScale = false;
      noiseTime = state.time;
      noise = pump = pumpVelocity = 0;
      bag.length = 0;
    }

    function transition(name, start, duration) {
      const previous = state.movement;
      state.movement = name;
      startedAt = start;
      endsAt = start + duration;
      state.largeScale =
        name in membraneStyles || name === "fork" || name === "raft";
      onTransition(name, previous, duration);
    }

    function followFilm(phase) {
      state.playhead = phase;
      if (phase < 4.36 || phase >= 590.48) {
        state.cycle = 1;
      }
      if (section < 0 || phase < cues[section][0]) {
        section = 0;
      }
      const previous = section;
      while (cues[section + 1][0] <= phase) {
        section++;
      }
      const [time, name] = cues[section];
      if (
        previous !== section ||
        state.movement !== name ||
        state.time >= endsAt + 0.001
      ) {
        transition(
          name,
          state.time - phase + time,
          cues[section + 1][0] - time,
        );
      }
      const sample = phase * sampleRate;
      const i = Math.floor(sample);
      const a = dynamics[i];
      const b = dynamics[Math.min(i + 1, dynamics.length - 1)];
      state.baseLoad = mix(a[0], b[0], sample - i);
      state.scaleCue = mix(a[1], b[1], sample - i);
      rapid = mix(a[2], b[2], sample - i);
    }

    function pickMovement(mode) {
      // Shuffle without replacement and avoid a repeated scene at the seam.
      if (!bag.length) {
        bag = groups[mode].slice();
        for (let j = bag.length - 1; j > 0; j--) {
          const k = Math.floor(next() * (j + 1));
          [bag[j], bag[k]] = [bag[k], bag[j]];
        }
        if (bag.at(-1) === state.movement) {
          bag.unshift(bag.pop());
        }
      }
      const name = bag.pop();
      const duration =
        liveDuration[name] ??
        (name === "column" || name === "tide"
          ? between(3, 6)
          : between(1.7, 3.9));
      transition(name, state.time, duration);
    }

    function followGenerator(mode, changed) {
      if (mode === 5) {
        if (state.movement !== "lab") {
          transition("lab", state.time, Infinity);
        }
        state.baseLoad = 17;
        rapid = 0.46;
        state.scaleCue = 0.73;
        return;
      }
      if (changed || state.time >= endsAt) {
        pickMovement(mode);
      }
      const { valves } = drive;
      state.baseLoad =
        (liveLoad[state.movement] ?? 0) * (0.92 + 0.36 * valves[1].a);
      rapid = 0.76 + 0.17 * valves[0].a;
      state.scaleCue = 0.56 + 0.18 * valves[3].a;
    }

    function updatePressure(dt) {
      if (state.time >= noiseTime) {
        noise = between(-1, 1);
        noiseTime = state.time + between(0.054, 0.56);
      }
      pumpVelocity += (91 * (noise - pump) - 11 * pumpVelocity) * dt;
      pump += pumpVelocity * dt;
      const name = state.movement;
      const agitation = agitationByScene[name] ?? 0.13;
      state.spray += (agitation - state.spray) * Math.min(1, dt * 16);
      state.pressure = clamp(
        0.56 + 0.63 * rapid + 0.36 * pump + 0.15 * state.spray,
        0.27,
        1.76,
      );

      const load = targetLoad(name, state.baseLoad, state.largeScale);
      const area = clamp((state.width * state.height) / 1.42, 0.68, 1.72);
      const goal = clamp(load * area * settings.density, 0, 184);
      state.flux +=
        (goal - state.flux) * Math.min(1, dt * (load > state.flux ? 18 : 10));
    }

    function step(dt) {
      const phase = ((state.time % totalTime) + totalTime) % totalTime;
      state.cycle = phase >= 255.4 && phase < 395.64 ? 1 : 0;
      const changed = previousMode !== settings.mode;
      if (changed) {
        section = -1;
        previousMode = settings.mode;
        bag.length = 0;
      }
      if (settings.mode === 0) {
        followFilm(phase);
      } else {
        followGenerator(settings.mode, changed);
      }
      state.elapsed = Math.max(0, state.time - startedAt);
      updatePressure(dt);
    }

    return {
      reset,
      step,
      get section() {
        return section;
      },
      get startedAt() {
        return startedAt;
      },
    };
  }

  // Seek starts a reproducible xorshift32 stream. The pressure valves and
  // large membranes use their own streams so their noise stays independent.
  function createRandom() {
    let seed = 214768;

    function reset(time) {
      seed = 214768 ^ Math.floor(time * 977) || 1;
    }

    function next() {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return (seed >>> 0) / 4294967296;
    }

    return {
      get seed() {
        return seed;
      },
      reset,
      next,
      between: (low, high) => low + (high - low) * next(),
      sign: () => (next() < 0.5 ? -1 : 1),
    };
  }

  // ── 流体と気泡 ──

  const inletScale = { lab: 0.47, fold: 0.91 };
  const downwardSpeed = {
    slant: 12,
    needle: 12,
    mix: 9.8,
    cloud: 9.8,
    foam: 9.8,
    fold: 9.8,
    spout: 5.5,
  };
  const upwardSpeed = { cloud: 11.3, foam: 11.3, beads: 7.6 };

  // Five damped valves share an independent noise stream. Opening a valve changes
  // the inlet momentum and imposed pressure gradient across the viewing cell.
  function createDrive(state, settings, random) {
    let gradX = 0;
    let gradY = 0;
    let loss = 1;
    let viscosity = 0.00125;
    let noiseSeed = 4;
    const valves = Array.from({ length: 5 }, () => ({
      a: 0,
      v: 0,
      next: 0,
      input: 0,
    }));

    function disturb() {
      noiseSeed ^= noiseSeed << 13;
      noiseSeed ^= noiseSeed >>> 17;
      noiseSeed ^= noiseSeed << 5;
      return (noiseSeed >>> 0) / 2147483648 - 1;
    }

    function resetPump() {
      noiseSeed = random.seed ^ 0x27b8b09;
      for (const valve of valves) {
        valve.a = disturb();
        valve.v = 0;
        valve.next = state.time;
        valve.input = 0;
      }
    }

    function updateValves(dt) {
      for (let index = 0; index < valves.length; index++) {
        const valve = valves[index];
        if (state.time >= valve.next) {
          valve.input = disturb();
          const interval =
            (0.102 + 0.078 * disturb()) * (index === 3 ? 2.5 : 1);
          valve.next = state.time + interval;
        }
        const frequency = 24 + 6 * index;
        valve.v +=
          dt *
          (frequency * frequency * (valve.input - valve.a) -
            1.13 * frequency * valve.v);
        valve.a += dt * valve.v;
      }
    }

    function pairInflow() {
      return (
        (-(state.width + 1.86) *
          (0.86 + 0.14 * Math.sqrt(settings.forceFactor))) /
        0.61
      );
    }

    function pulse(center, width) {
      return Math.exp(-(((state.elapsed - center) / width) ** 2));
    }

    // Opposing feeds: a falling stream on the left and a rising jet on the
    // right. Additional side inlets interrupt the wakes in the more active scenes.
    function opposingFeeds(dt, port, load) {
      const { width, height, movement } = state;
      const primary = valves[0].a;
      const secondary = valves[1].a;
      const lateral = valves[2].a;
      const drift = valves[3].a;
      const vertical = valves[4].a;
      const fast = movement === "slant" || movement === "needle";
      const spray = movement === "cloud" || movement === "foam";
      const mixing = movement === "mix" || spray || movement === "fold";
      const slow = movement === "lab";
      const scale = inletScale[movement] ?? 1;
      const down = load * scale * (downwardSpeed[movement] ?? 8.9);
      const up = load * scale * (upwardSpeed[movement] ?? 10.9);
      const throttle = mixing ? 0.91 : 0.74;
      const inletX = 0.263 * width + 0.151 * drift;

      port(
        inletX,
        0.5 * height - 0.026,
        0.39 + 0.095 * vertical,
        up * (0.07 + 0.49 * secondary),
        -up * (1 + throttle * primary),
        dt,
      );
      port(
        -0.262 * width + 0.183 * lateral,
        -0.5 * height + 0.01,
        0.367 + 0.068 * drift,
        down * (0.68 + 0.45 * vertical),
        down * (0.79 + 0.6 * secondary),
        dt,
      );
      if (mixing || slow || movement === "beads" || movement === "jet") {
        port(
          0.5 * width - 0.02,
          0.04 + 0.31 * vertical,
          0.275,
          -up * (0.43 + 0.49 * lateral),
          up * (0.45 * drift - 0.24),
          dt,
        );
      }
      if (spray || movement === "fold" || fast) {
        port(
          -0.5 * width,
          0.21 * secondary - 0.11,
          0.317,
          down * (0.81 + 0.41 * lateral),
          down * (0.59 + 0.56 * primary),
          dt,
        );
      }
      gradX = (1.3 + 38.1 * lateral + 21.9 * drift) * scale * load;
      gradY = (-3.1 + 52.8 * vertical + 23.8 * secondary) * scale * load;
      loss = slow ? 2.65 : 1.94;
    }

    function supply(dt, port) {
      updateValves(dt);
      const { movement, elapsed, width, height, largeScale } = state;
      const { forceFactor, viscFactor } = settings;
      const primary = valves[0].a;
      const secondary = valves[1].a;
      const lateral = valves[2].a;
      const drift = valves[3].a;
      const vertical = valves[4].a;
      const left = -0.5 * width;
      const right = 0.5 * width;
      const top = -0.5 * height;
      const bottom = 0.5 * height;
      const load = clamp(state.pressure, 0.5, 1.48) * forceFactor;
      viscosity = 0.00125 * viscFactor;
      gradX = 0;
      gradY = 0;
      loss = 2.6;

      if (movement === "black") {
        loss = 21;
        return;
      }
      if (movement === "turn") {
        // A lateral pressure surge precedes a brief reversal of the feed.
        loss = 6;
        gradX =
          (1.82 +
            5 * pulse(0.22, 0.09) +
            11.5 * pulse(0.53, 0.077) +
            primary * 6.4 -
            6.1 * pulse(0.34, 0.069)) *
          width;
        gradY =
          (7.68 +
            7.4 * secondary -
            13 * ramp(0.4, 0.52, elapsed) -
            21 * pulse(0.516, 0.045)) *
          height;
        port(
          -0.23 * width,
          top + 0.04,
          0.32,
          0.4 + 1.16 * lateral,
          1.94 + 0.71 * drift,
          dt,
        );
      } else if (movement === "rain") {
        loss = 3.1;
        gradX = 1.95 * primary;
        gradY = (1.6 + 5.11 * pulse(0.37, 0.083) + 1.28 * vertical) * height;
        port(
          width * (0.084 + 0.046 * secondary),
          top - 0.028,
          0.35 * width,
          0.24 * lateral,
          1.2 + 5.4 * ramp(0.233, 0.436, elapsed),
          dt,
        );
        port(right - 0.105, bottom, 0.27, -0.4, -0.61 + primary, dt);
        port(left + 0.105, bottom, 0.27, 0.4, -0.71 + secondary, dt);
      } else if (movement === "tide") {
        loss = 4.3;
        gradX = -0.31 * primary;
        gradY = elapsed < 1.4 ? -3.29 : 6.9 * drift + 2.91 * secondary;
        const speed = elapsed < 1.4 ? -1.13 : 1.34 * drift + 0.56 * primary;
        port(
          0.39 * width,
          speed < 0 ? bottom : top,
          0.22,
          0.23 * vertical,
          speed,
          dt,
        );
      } else if (movement === "pool") {
        // Opposed axial streams load the walls unequally.
        loss = 4.7;
        gradX = 0.82 * primary;
        gradY = 1.97 * vertical;
        const surge =
          1.7 * pulse(6.02, 0.18) +
          2.2 * pulse(7.02, 0.23) +
          3.1 * pulse(8.74, 0.22);
        port(
          0.049 * secondary,
          top - 0.02,
          0.29,
          0.53 * drift,
          (1.12 + surge + 0.36 * primary) * forceFactor,
          dt,
        );
        port(
          0.038 * lateral,
          bottom + 0.02,
          0.32,
          0.59 * secondary,
          -(1.28 + 0.46 * lateral + 2.5 * pulse(9.44, 0.16)) * forceFactor,
          dt,
        );
      } else if (movement === "pair") {
        loss = 2.8;
        gradX =
          pairInflow() * (1.28 + 30.65 * pulse(0.386, 0.07) + 0.46 * lateral);
        gradY = 1.94 * vertical;
        port(
          right - 0.01,
          0.29,
          0.38,
          pairInflow() * 0.94,
          -1.22 + 0.32 * secondary,
          dt,
        );
        port(
          right - 0.01,
          -0.31,
          0.43,
          pairInflow(),
          1.15 + 0.48 * primary,
          dt,
        );
      } else if (movement === "raft") {
        loss = 2.44;
        gradX = -(4.35 + 4.2 * pulse(0.12, 0.16)) * width;
        gradY = 4 * vertical;
        port(right - 0.02, 0.1, 0.56, -2.4 * width, 0.89 * drift, dt);
      } else if (largeScale) {
        loss = 5.6;
        gradX = 1.42 * primary + 0.39 * secondary;
        gradY = 1.5 * drift + 1.16 * vertical;
        port(
          0.27 * width,
          bottom,
          0.38,
          0.57 * drift,
          -0.54 + 0.8 * lateral,
          dt,
        );
        port(
          -0.32 * width,
          top,
          0.41,
          0.61 * secondary,
          0.47 + 0.82 * primary,
          dt,
        );
      } else if (movement === "hush") {
        loss = 4.9;
        gradX = 1.97 * secondary;
        gradY = 3.21 * lateral;
      } else if (movement === "drift" || movement === "mist") {
        loss = 8.1;
        gradX = 98 * secondary + 39 * lateral + 8;
        gradY = 107 * primary + 29 * drift - 77 * vertical;
        port(
          left,
          0.15 * drift,
          0.43,
          6.6 + 4.8 * lateral,
          5.4 + 4.6 * vertical,
          dt,
        );
        port(
          0.23 * width,
          bottom,
          0.39,
          3.74 * lateral,
          -8.2 - 4.8 * secondary,
          dt,
        );
      } else {
        opposingFeeds(dt, port, load);
      }

      if (
        (largeScale && movement !== "pair") ||
        movement === "rain" ||
        movement === "turn" ||
        movement === "hush" ||
        movement === "drift" ||
        movement === "mist"
      ) {
        gradX *= forceFactor;
        gradY *= forceFactor;
      }
    }

    return {
      reset: resetPump,
      valves,
      pairInflow,
      supply,
      get gradX() {
        return gradX;
      },
      get gradY() {
        return gradY;
      },
      get loss() {
        return loss;
      },
      get viscosity() {
        return viscosity;
      },
    };
  }

  // Staggered MAC grid. The pressure impulse divided by grid spacing lives at
  // cell centres (i+½, j+½). u and v live on the left and top faces respectively.
  function createLiquid(state, drive) {
    let nx, ny, stride, spacing, originX, originY, width, height;
    let u, v, tentativeU, tentativeV, pressure, forceX, forceY, divergence;
    let departureU, departureV, accelerationX, accelerationY;
    let step = 0;
    let pre = 0;
    let post = 0;
    const sample = new Float64Array(9);

    function field() {
      return new Float32Array((ny + 3) * stride);
    }

    function reset(inletVelocity = 0) {
      width = state.width;
      height = state.height;
      spacing = Math.max(0.036, Math.max(width, height) / 48);
      nx = Math.ceil((width + 0.58) / spacing);
      ny = Math.ceil((height + 0.58) / spacing);
      stride = nx + 3;
      originX = 1 + nx * 0.5;
      originY = 1 + ny * 0.5;
      u = field();
      u.fill(inletVelocity);
      v = field();
      tentativeU = field();
      tentativeV = field();
      pressure = field();
      forceX = field();
      forceY = field();
      divergence = field();
      accelerationX = field();
      accelerationY = field();
      departureU = field();
      departureV = field();
      step = pre = post = 0;
    }

    function bilinear(values, x, y) {
      const i = x | 0;
      const j = y | 0;
      const k = i + j * stride;
      const dx = x - i;
      const dy = y - j;
      return (
        (values[k] + dx * (values[k + 1] - values[k])) * (1 - dy) +
        (values[k + stride] +
          dx * (values[k + 1 + stride] - values[k + stride])) *
          dy
      );
    }

    // The field is planar at every depth. The returned scratch buffer is valid
    // until the next sample. Only u,v are refreshed for a short query.
    function at(x, y, _z = 1, full = false) {
      const i = clamp(originX + x / spacing, 1.52, nx + 0.48);
      const j = clamp(originY + y / spacing, 1.52, ny + 0.48);
      const centerX = i - 0.5;
      const centerY = j - 0.5;
      sample[0] = bilinear(u, i, centerY);
      sample[1] = bilinear(v, centerX, j);
      if (full) {
        sample[2] = bilinear(accelerationX, i, centerY);
        sample[3] = bilinear(accelerationY, centerX, j);
        sample[4] =
          (bilinear(u, i + 0.5, centerY) - bilinear(u, i - 0.5, centerY)) /
          spacing;
        sample[5] =
          (bilinear(u, i, centerY + 0.5) - bilinear(u, i, centerY - 0.5)) /
          spacing;
        sample[6] =
          (bilinear(v, centerX + 0.5, j) - bilinear(v, centerX - 0.5, j)) /
          spacing;
        sample[7] =
          (bilinear(v, centerX, j + 0.5) - bilinear(v, centerX, j - 0.5)) /
          spacing;
        sample[8] = (bilinear(pressure, centerX, centerY) * spacing) / DT;
      }
      return sample;
    }

    // Spread a bubble's reaction force to neighbouring faces with a compact kernel.
    function force(x, y, fx, fy, radius = 0.048) {
      const cx = originX + x / spacing;
      const cy = originY + y / spacing;
      const reach = Math.max(1.08, radius / spacing);
      const inverseRadiusSquared = 1 / (reach * reach);
      const left = Math.max(1, Math.floor(cx - reach));
      const right = Math.min(nx + 1, Math.ceil(cx + reach));
      const top = Math.max(1, Math.floor(cy - reach));
      const bottom = Math.min(ny + 1, Math.ceil(cy + reach));
      for (let j = top; j <= bottom; j++) {
        const dyU = (j + 0.5 - cy) ** 2;
        const dyV = (j - cy) ** 2;
        for (let i = left, k = i + j * stride; i <= right; i++, k++) {
          const weightU = Math.max(
            0,
            1 - inverseRadiusSquared * ((i - cx) ** 2 + dyU),
          );
          const weightV = Math.max(
            0,
            1 - inverseRadiusSquared * ((i + 0.5 - cx) ** 2 + dyV),
          );
          forceX[k] += weightU * weightU * fx;
          forceY[k] += weightV * weightV * fy;
        }
      }
    }

    // Drive a small inlet patch toward the velocity supplied by its valve.
    function port(x, y, radius, targetU, targetV, dt) {
      const cx = originX + x / spacing;
      const cy = originY + y / spacing;
      const reach = radius / spacing;
      const inverseRadiusSquared = 1 / (reach * reach);
      const left = Math.max(1, Math.floor(cx - reach));
      const right = Math.min(nx, Math.ceil(cx + reach));
      const top = Math.max(1, Math.floor(cy - reach));
      const bottom = Math.min(ny, Math.ceil(cy + reach));
      for (let j = top; j <= bottom; j++) {
        for (let i = left, k = i + j * stride; i <= right; i++, k++) {
          const weight =
            1 -
            inverseRadiusSquared * ((i + 0.5 - cx) ** 2 + (j + 0.5 - cy) ** 2);
          if (weight <= 0) {
            continue;
          }
          const gain = dt * 96 * weight * weight;
          forceX[k] += ((targetU - u[k]) * gain) / dt;
          forceY[k] += ((targetV - v[k]) * gain) / dt;
        }
      }
    }

    // Backtrace each face, then apply damping, explicit viscosity and body forces.
    // Keep the departure velocity for the material derivative after projection.
    function transport(dt) {
      const { viscosity, loss, gradX, gradY } = drive;
      const travel = dt / spacing;
      const diffusion = clamp((viscosity * dt) / (spacing * spacing), 0, 0.195);
      const damping = Math.exp(-dt * loss);
      for (let j = 1; j <= ny + 1; j++) {
        for (let i = 1, k = j * stride + 1; i <= nx + 1; i++, k++) {
          const vAtU =
            (v[k] + v[k - 1] + v[k + stride] + v[k + stride - 1]) * 0.25;
          const uAtV =
            (u[k] + u[k + 1] + u[k - stride] + u[k - stride + 1]) * 0.25;
          const oldU = bilinear(
            u,
            clamp(i - travel * u[k], 1, nx + 1),
            clamp(j - travel * vAtU, 1, ny),
          );
          departureU[k] = oldU;
          const oldV = bilinear(
            v,
            clamp(i - travel * uAtV, 1, nx),
            clamp(j - travel * v[k], 1, ny + 1),
          );
          departureV[k] = oldV;
          const laplaceU =
            u[k - 1] + u[k + 1] + u[k - stride] + u[k + stride] - 4 * u[k];
          const laplaceV =
            v[k - 1] + v[k + 1] + v[k - stride] + v[k + stride] - 4 * v[k];
          tentativeU[k] =
            damping * oldU +
            diffusion * laplaceU +
            dt * (gradX + clamp(forceX[k], -1900, 1900));
          tentativeV[k] =
            damping * oldV +
            diffusion * laplaceV +
            dt * (gradY + clamp(forceY[k], -1900, 1900));
        }
      }
      forceX.fill(0);
      forceY.fill(0);
    }

    function assembleDivergence(measure) {
      let squared = 0;
      for (let row = stride; row <= ny * stride; row += stride) {
        for (let k = row + 1; k <= row + nx; k++) {
          const value =
            tentativeU[k + 1] -
            tentativeU[k] +
            tentativeV[k + stride] -
            tentativeV[k];
          divergence[k] = value;
          if (measure) {
            squared += value * value;
          }
          pressure[k] *= 0.89;
        }
      }
      return squared;
    }

    // In-place successive over-relaxation with zero ambient pressure.
    function solvePressure() {
      for (let sweep = 0; sweep < 14; sweep++) {
        for (let row = stride; row <= ny * stride; row += stride) {
          for (let k = row + 1; k <= row + nx; k++) {
            pressure[k] =
              -0.695 * pressure[k] +
              0.42375 *
                (pressure[k - stride] +
                  pressure[k + stride] +
                  pressure[k + 1] +
                  pressure[k - 1] -
                  divergence[k]);
          }
        }
      }
    }

    // Zero normal derivative at the ghost faces.
    function extend(values, columns, rows) {
      for (let row = stride; row <= rows * stride; row += stride) {
        values[row] = values[row + 1];
        values[row + columns + 1] = values[row + columns];
      }
      for (let i = 0; i <= columns + 1; i++) {
        values[i] = values[i + stride];
        values[i + (rows + 1) * stride] = values[i + rows * stride];
      }
    }

    function project(dt) {
      for (let j = 1; j <= ny + 1; j++) {
        for (let k = j * stride + 1; k <= j * stride + nx + 1; k++) {
          u[k] = tentativeU[k] - pressure[k] + pressure[k - 1];
          v[k] = tentativeV[k] - pressure[k] + pressure[k - stride];
          accelerationX[k] =
            0.38 * accelerationX[k] + (0.62 * (u[k] - departureU[k])) / dt;
          accelerationY[k] =
            0.38 * accelerationY[k] + (0.62 * (v[k] - departureV[k])) / dt;
        }
      }
      extend(u, nx + 1, ny);
      extend(v, nx, ny + 1);
    }

    function measureProjection(before) {
      let after = 0;
      for (let row = stride; row <= ny * stride; row += stride) {
        for (let k = row + 1; k <= row + nx; k++) {
          after += (u[k + 1] - u[k] + v[k + stride] - v[k]) ** 2;
        }
      }
      pre = Math.sqrt(before / (nx * ny)) / spacing;
      post = Math.sqrt(after / (nx * ny)) / spacing;
    }

    function advance(dt) {
      if (!u || width !== state.width || height !== state.height) {
        reset();
      }
      step++;
      drive.supply(dt, port);
      transport(dt);
      const measure = step % 24 === 0;
      const before = assembleDivergence(measure);
      solvePressure();
      project(dt);
      if (measure) {
        measureProjection(before);
      }
    }

    return { at, force, advance, reset, stats: () => [pre, post, nx, ny] };
  }

  // Two-way coupled dispersed phase. All material coefficients are in lens
  // lengths and simulation seconds. Position, volume and velocity are stored
  // before projection. The liquid is a planar slab, not a 3D Navier-Stokes DNS.
  function createBubbles({ state, settings, liquid, random }) {
    const drops = [];
    const { between } = random;

    function add(x, y, z, r, u = 0, v = 0) {
      if (drops.length >= 278) {
        return;
      }
      const f = liquid.at(x, y);
      const R = r * z;
      const bubble = {
        x: x * z,
        y: y * z,
        z,
        r: R,
        u: f[0] * z ** 0.72 + u * z,
        v: f[1] * z ** 0.72 + v * z,
        w: between(-0.34, 0.33) * z,
        age: 0,
        life: between(1.6, 2.92),
        entry: 0.025,
        phi: 0,
        angle: 0,
        dx: 0,
        dy: 0,
        qx: 0,
        qy: 0,
        crush: 0,
        rough: 0,
        lens: between(0.81, 1.13),
        cam: between(0.78, 1.27),
        strain: 0,
        lip: 0,
        oldP: 0,
        stretch: 0,
        film: 0,
        peer: null,
      };
      drops.push(bubble);
      return bubble;
    }

    function addGroup(x, y, z, r, count, u = 0, v = 0) {
      const direction = between(0, TAU);
      let dirX = cos(direction);
      let dirY = sin(direction);
      for (let j = 0; j < count; j++) {
        add(x, y, z, r, u, v);
        const nextRadius =
          j === 0 ? r * between(0.28, 0.83) : r * between(0.56, 1.08);
        const spacing = (nextRadius + r) * between(0.96, 1.1);
        dirX += between(-0.38, 0.38);
        dirY += between(-0.38, 0.38);
        const inverseLength = 1 / sqrt(0.001 + dirX * dirX + dirY * dirY);
        x += spacing * dirX * inverseLength;
        y += spacing * dirY * inverseLength;
        z += spacing * between(-0.47, 0.47);
        r = max(0.0035, nextRadius);
      }
    }

    function pinch(parent, sigma) {
      const radius = parent.r;
      const share = between(0.22, 0.49);
      const axisX = cos(parent.angle);
      const axisY = sin(parent.angle);
      const retainedRadius = radius * Math.cbrt(1 - share);
      const newRadius = radius * Math.cbrt(share);
      const separation = (retainedRadius + newRadius) * 1.01;
      const child = add(
        (parent.x + axisX * separation * (1 - share)) / parent.z,
        (parent.y + axisY * separation * (1 - share)) / parent.z,
        parent.z,
        newRadius / parent.z,
      );
      if (!child) {
        return;
      }
      // Split volume and momentum about the former centre of mass.
      const speed = sqrt(sigma / radius) * 1.42;
      child.u = parent.u + axisX * speed * (1 - share);
      child.v = parent.v + axisY * speed * (1 - share);
      child.w = parent.w;
      parent.u -= axisX * speed * share;
      parent.v -= axisY * speed * share;
      parent.x -= axisX * separation * share;
      parent.y -= axisY * separation * share;
      parent.r = retainedRadius;
      child.entry = 0.0001;
      child.age = 0.007;
      child.life = clamp(parent.life - parent.age, 0.13, 1.85);
      parent.stretch = 0;
      parent.dx = parent.dy = 0;
      child.qx = parent.qx *= 0.36;
      child.qy = parent.qy *= 0.36;
      parent.crush = child.crush = 0.45;
      child.oldP = parent.oldP;
    }

    function step(dt) {
      const { width, height, movement } = state;
      // Iterate backwards. A child created during pinch-off starts moving on
      // the following step, even if an older bubble leaves the frame here.
      for (let i = drops.length - 1; i >= 0; i--) {
        const bubble = drops[i];
        const splitTension = advect(
          bubble,
          dt,
          liquid,
          settings,
          movement,
          drops.length,
        );
        if (splitTension) {
          pinch(bubble, splitTension);
        }
        const { x, y, z, age, life } = bubble;
        if (
          z < 0.39 ||
          z > 3.3 ||
          age > life ||
          abs(x) > (width * 0.5 + 0.23) * z ||
          abs(y) > (height * 0.5 + 0.23) * z
        ) {
          drops[i] = drops[drops.length - 1];
          drops.pop();
        }
      }
      resolveContacts(drops, dt, settings);
    }

    function fadePrevious(count, fast) {
      for (let i = 0; i < count; i++) {
        const bubble = drops[i];
        bubble.life = min(
          bubble.life,
          bubble.age + (fast ? 0.071 : between(0.05, 0.24)),
        );
      }
    }
    return {
      drops,
      add,
      addGroup,
      step,
      fadePrevious,
      reset() {
        drops.length = 0;
      },
    };
  }

  const rhoGas = 0.002;
  const addedMass = 0.5;
  const dragBase = 3 / (8 * (rhoGas + addedMass));

  // Stress balance in a quadrupolar basis. qx,qy are the two independent
  // components of a traceless log strain tensor. The implicit stiff update
  // uses the l=2 inviscid gas-bubble capillary frequency 12 sigma/(rho R^3).
  function advect(bubble, dt, liquid, settings, movement, count) {
    const { viscFactor, tensionFactor } = settings;
    const z = bubble.z;
    const x = bubble.x / z;
    const y = bubble.y / z;
    const radius = bubble.r;
    const field = liquid.at(x, y, z, true);
    const shallow =
      movement === "tide" || movement === "turn" || movement === "rain";
    const depthScale = shallow ? z : z ** 0.72;
    const slipX = field[0] * depthScale - bubble.u;
    const slipY = field[1] * depthScale - bubble.v;
    const slipSquared = slipX * slipX + slipY * slipY;
    const slip = sqrt(slipSquared + 1e-6);
    const viscosity = 0.00059 * viscFactor;
    const tension = 0.0082 * tensionFactor;
    const reynolds = (2 * radius * slip) / viscosity;
    const dragCoefficient =
      (24 / reynolds) * (1 + 0.15 * reynolds ** 0.687) +
      0.36 +
      0.31 * bubble.strain;
    const drag = (dragBase * dragCoefficient * slip) / radius;
    const curl = clamp(field[6] - field[5], -69, 69);
    // Added mass, buoyancy, drag and a lift term normal to the slip.
    // Limit the response at grid frequencies for bubbles spanning many cells.
    const ratio = (1 + addedMass) / (rhoGas + addedMass);
    const beta = (ratio * depthScale) / (1 + (0.71 * radius) / 0.052);
    const buoyancy =
      ((shallow ? 1.5 : 12.8) * (1 - rhoGas)) / (rhoGas + addedMass);
    const gX = beta * field[2] + 0.43 * slipY * curl;
    const gY = beta * field[3] - 0.43 * slipX * curl - buoyancy;
    const effectiveStep = dt / (1 + dt * drag);
    const dx = clamp(gX, -425, 425);
    const dy = clamp(gY, -425, 425);
    bubble.u += effectiveStep * (drag * slipX + dx);
    bubble.v += effectiveStep * (drag * slipY + dy);
    // Pressure changes push the bubble across the focal slab. Weak damping
    // represents the faces of the cell. The film does not rotate as a sprite.
    const dp = field[8] - bubble.oldP;
    bubble.oldP = field[8];
    bubble.w +=
      clamp(-1.6 * dp, -0.66, 0.66) + dt * (1.45 * (1.3 - z) - 2.5 * bubble.w);
    bubble.w = clamp(bubble.w, -1.96, 2.28);
    // An equal-direction wake momentum source in the liquid opposes drag.
    // Regularise the point force with a compact kernel and the local void ratio.
    if (radius > 0.007) {
      const h = max(0.077, (1.95 * radius) / z);
      const fraction = min(0.23, 0.68 * (radius / (z * h)) ** 2);
      const impulse = (fraction * drag) / (1 + dt * drag) / depthScale;
      liquid.force(x, y, -slipX * impulse, -slipY * impulse, h);
    }
    // Slip flattens the leading face. Extension in the carrier stretches
    // the neck in the tensile eigen-direction. Independent harmonics persist
    // while a bubble rebounds after a collision.
    const s1 = field[4] - field[7];
    const s2 = field[5] + field[6];
    const rate = sqrt(s1 * s1 + s2 * s2 + 0.00001);
    const weber = (2 * slipSquared * radius) / tension;
    const frequencySquared = (12 * tension) / (radius * radius * radius);
    const frequency = sqrt(frequencySquared);
    const damping =
      (10 * viscosity) / (radius * radius) + 0.73 * frequency + 0.31 * rate;
    const stretch = rate / frequency;
    const capillary = (1.23 * stretch) / (1.09 + stretch);
    const flatten = (0.42 * weber) / (weber + 4);
    const targetX =
      (capillary * s1) / rate -
      (flatten * (slipX * slipX - slipY * slipY)) / (slipSquared + 0.001);
    const targetY =
      (capillary * s2) / rate -
      (flatten * (2 * slipX * slipY)) / (slipSquared + 0.001);
    const implicitScale = 1 / (1 + dt * damping + dt * dt * frequencySquared);
    const rotation = curl * dt * 0.45;
    const rotatedX = bubble.qx - bubble.qy * rotation;
    const rotatedY = bubble.qy + bubble.qx * rotation;
    bubble.dx =
      (bubble.dx + dt * frequencySquared * (targetX - rotatedX)) *
      implicitScale;
    bubble.dy =
      (bubble.dy + dt * frequencySquared * (targetY - rotatedY)) *
      implicitScale;
    bubble.qx = rotatedX + dt * bubble.dx;
    bubble.qy = rotatedY + dt * bubble.dy;
    const strain = sqrt(bubble.qx * bubble.qx + bubble.qy * bubble.qy);
    if (strain > 1.28) {
      const scale = 1.28 / strain;
      bubble.qx *= scale;
      bubble.qy *= scale;
      bubble.dx *= 0.62;
      bubble.dy *= 0.62;
    }
    bubble.strain = min(1.28, strain);
    const angleDelta = 0.5 * Math.atan2(bubble.qy, bubble.qx) - bubble.angle;
    bubble.angle += angleDelta - Math.PI * Math.round(angleDelta / Math.PI);
    bubble.rough = clamp(
      0.047 + 0.86 * bubble.strain + 0.17 * flatten + 1.47 * bubble.crush,
      0.04,
      1.23,
    );
    const asymmetry = clamp(
      (slipY * cos(bubble.angle) - slipX * sin(bubble.angle)) / (slip + 0.12),
      -1,
      1,
    );
    bubble.lip += (asymmetry - bubble.lip) * min(0.72, dt * frequency * 0.75);
    bubble.phi =
      bubble.lip * 2.2 +
      0.8 *
        clamp(
          (bubble.qx * bubble.dy - bubble.qy * bubble.dx) / frequency,
          -0.7,
          0.7,
        );
    bubble.crush *= 0.91;
    bubble.age += dt;
    bubble.x += dt * bubble.u;
    bubble.y += dt * bubble.v;
    bubble.z += dt * bubble.w;
    // A large Weber number alone does not cause instant breakup. Require
    // a neck to remain stretched for a fraction of a capillary period.
    bubble.stretch = max(
      0,
      bubble.stretch + dt * (bubble.strain > 0.67 && stretch > 0.72 ? 1 : -1.8),
    );
    return bubble.stretch > 0.83 / frequency + 0.011 &&
      bubble.age > 0.046 &&
      radius > 0.024 &&
      count < 233 &&
      bubble.z > 0.43 &&
      bubble.life - bubble.age > 0.12
      ? tension
      : 0;
  }

  // Wet-foam contact. Normal repulsion plus viscous drag on the full
  // relative velocity (Durian-type model). Long-lived, slow contacts can
  // drain. The joined gas volume and barycentric momentum are conserved.
  function resolveContacts(drops, dt, { viscFactor, tensionFactor }) {
    for (let i = 1; i < drops.length; i++) {
      const a = drops[i];
      if (a.life <= a.age) {
        continue;
      }
      let draining = false;
      for (let j = 0; j < i; j++) {
        const b = drops[j];
        const combinedRadius = a.r + b.r;
        let x = b.x - a.x;
        let y = b.y - a.y;
        let z = b.z - a.z;
        if (
          abs(x) > combinedRadius * 1.27 ||
          abs(y) > combinedRadius * 1.27 ||
          abs(z) > combinedRadius * 1.27 ||
          b.life <= b.age
        ) {
          continue;
        }
        const distanceSquared = x * x + y * y + z * z;
        if (
          distanceSquared >= combinedRadius * combinedRadius * 1.58 ||
          distanceSquared < 1e-14
        ) {
          continue;
        }
        const distance = sqrt(distanceSquared);
        x /= distance;
        y /= distance;
        z /= distance;
        const relativeU = b.u - a.u;
        const relativeV = b.v - a.v;
        const relativeW = b.w - a.w;
        const normalSpeed = x * relativeU + y * relativeV + z * relativeW;
        const volumeA = a.r ** 3;
        const volumeB = b.r ** 3;
        const weightA = volumeB / (volumeA + volumeB);
        const weightB = 1 - weightA;
        const cos2 = x * x - y * y;
        const sin2 = 2 * x * y;
        const gap =
          combinedRadius +
          0.45 *
            (a.r * (a.qx * cos2 + a.qy * sin2) +
              b.r * (b.qx * cos2 + b.qy * sin2)) -
          distance;
        if (gap <= 0) {
          continue;
        }
        const damp = (0.24 * viscFactor) / (1 + 0.24 * viscFactor);
        const impulse = clamp(
          31 * gap * tensionFactor - 0.45 * normalSpeed,
          0,
          2.18,
        );
        const impulseX = x * impulse - damp * relativeU;
        const impulseY = y * impulse - damp * relativeV;
        const impulseZ = z * impulse - damp * relativeW;
        a.u -= impulseX * weightA;
        a.v -= impulseY * weightA;
        a.w -= impulseZ * weightA;
        b.u += impulseX * weightB;
        b.v += impulseY * weightB;
        b.w += impulseZ * weightB;
        const push = max(0, gap - 0.07 * combinedRadius) * 0.42;
        a.x -= x * weightA * push;
        a.y -= y * weightA * push;
        a.z -= z * weightA * push;
        b.x += x * weightB * push;
        b.y += y * weightB * push;
        b.z += z * weightB * push;
        const shear = clamp(gap / combinedRadius + 0.17 * impulse);
        a.crush = max(a.crush, shear);
        b.crush = max(b.crush, shear);
        a.dx -= shear * cos2 * 17 * weightA;
        a.dy -= shear * sin2 * 17 * weightA;
        b.dx -= shear * cos2 * 17 * weightB;
        b.dy -= shear * sin2 * 17 * weightB;
        if (
          abs(normalSpeed) < 0.85 &&
          distance < 1.04 * combinedRadius &&
          combinedRadius < 0.17
        ) {
          draining = true;
          if (a.peer !== b) {
            a.peer = b;
            a.film = 0;
          }
          a.film += dt / viscFactor;
          if (a.film > 0.05 + 0.36 * combinedRadius) {
            for (const key of ["x", "y", "z", "u", "v", "w"]) {
              b[key] = weightB * a[key] + weightA * b[key];
            }
            b.r = Math.cbrt(volumeA + volumeB);
            b.stretch = 0;
            b.dx = b.dy = 0;
            b.qx += 0.38 * cos2;
            b.qy += 0.38 * sin2;
            a.life = -1;
            a.peer = null;
            break;
          }
        }
      }
      if (!draining) {
        a.film = 0;
        a.peer = null;
      }
    }
  }

  const initialCount = { cloud: 92, foam: 108, mix: 18, jet: 11, lab: 11 };
  const releaseGain = {
    lab: 3.3,
    hush: 1.2,
    rain: 4.1,
    drift: 7.3,
    mist: 7.3,
    cloud: 9.8,
    foam: 9.8,
  };
  const upperInletBias = { beads: 0.32, spout: 0.21, needle: 0.68 };
  const fineFraction = { foam: 0.41, mix: 0.54, cloud: 0.72 };
  const lifetime = { lab: [0.79, 2.3], hush: [0.14, 0.72] };
  const normalLifetime = [0.18, 0.64];

  // The gas fraction sets an inlet flux, not the velocity of the dispersed phase.
  // A cut to a new macro shot can expose gas already present inside the cell.
  function createEmitter({ state, settings, random, liquid, drive, bubbles }) {
    const { drops, add, addGroup } = bubbles;
    const { next, between } = random;
    const { valves } = drive;
    let nextJet = 0;
    let burstClock = 0;

    function prime(scene) {
      burstClock = 0;
      const { width, height } = state;
      const { density } = settings;
      if (scene === "rain") {
        for (let i = 0; i < 19 * density; i++) {
          const x = (0.105 + 0.19 * (next() + next() - 1)) * width;
          const y = between(-0.52, 0.26) * height;
          add(x, y, between(0.91, 1.31), between(0.006, 0.021), 0, 0.4);
        }
      } else if (scene === "turn") {
        for (let i = 0; i < 9 * density; i++) {
          add(
            (0.134 + between(-0.101, 0.101)) * width,
            between(-0.85, 0.02) * height,
            between(0.99, 1.36),
            between(0.006, 0.019),
          );
        }
      } else if (scene === "tide") {
        for (let i = 0; i < 3; i++) {
          add(
            0.39 * width,
            (-0.19 + i * 0.31 + between(-0.07, 0.07)) * height,
            1.2,
            between(0.006, 0.019),
            0,
            -0.8,
          );
        }
      } else if (scene in initialCount) {
        const amount = initialCount[scene];
        for (let i = 0; i < amount * density && drops.length < 230; i++) {
          const x = between(-0.5, 0.5) * width;
          const y = between(-0.53, 0.53) * height;
          const radius =
            amount > 30
              ? 0.003 + 0.032 * next() ** 3
              : 0.005 + 0.046 * next() ** 2;
          add(x, y, between(0.81, 1.85), radius);
        }
      }
    }

    function step(dt) {
      const { width, height, movement: scene, largeScale, flux, time } = state;
      const { density } = settings;
      if (scene === "tide" && time >= nextJet) {
        const v = liquid.at(0.38 * width, 0)[1];
        addGroup(
          0.385 * width,
          Math.sign(-v) * 0.53 * height,
          1.25,
          between(0.008, 0.021),
          next() < 0.28 ? 2 : 1,
        );
        nextJet = time + between(0.36, 0.93) / density;
      }
      if (largeScale || scene === "black" || scene === "turn") {
        return;
      }
      let visible = 0;
      for (const p of drops) {
        if (
          abs(p.x) < (0.5 * width + 0.025) * p.z &&
          abs(p.y) < (0.5 * height + 0.025) * p.z
        ) {
          visible++;
        }
      }
      const gain = releaseGain[scene] ?? 10.7;
      const target = flux * (1 - ramp(185, 265, drops.length));
      const rate = max(0, target * gain + (target - visible) * 13);
      burstClock -= dt * rate;
      for (let n = 0; burstClock <= 0 && rate > 0.14 && n < 8; n++) {
        burstClock += emitGroup() * between(0.51, 1.44);
      }
      burstClock = max(burstClock, -5);
    }

    // Sample a radius, depth and inlet for every group in a fixed order so
    // that seeking back to this burst consumes the same random sequence.
    function emitGroup() {
      const { width, height, movement: scene, scaleCue } = state;
      const plume = scene === "spout" || scene === "beads";
      const slow = scene === "drift" || scene === "hush" || scene === "mist";
      const lab = scene === "lab";
      const bias =
        (upperInletBias[scene] ?? 0.44) + 0.26 * (valves[1].a - valves[0].a);
      const lateral = valves[2].a;
      const drift = valves[3].a;
      let radius = (0.007 + 0.059 * next() ** 2.38) * (0.68 + 0.59 * scaleCue);
      let z = between(0.79, 1.98);
      let x;
      let y;
      let count = 1;
      let inletU = 0;
      let inletV = 0;
      let approaching = false;
      const fromTop = next() < clamp(bias);
      if (scene === "rain") {
        x = between(-0.185, 0.382) * width;
        y = -0.536 * height;
        radius = between(0.004, 0.022);
        inletV = 0.24;
      } else if (slow) {
        x = between(-0.44, 0.46) * width;
        y = between(-0.49, 0.49) * height;
        radius *= scene === "mist" ? 0.37 : 0.71;
        approaching = true;
      } else if (scene in fineFraction) {
        const thin = next() < fineFraction[scene];
        radius = thin
          ? 0.0046 + 0.014 * next() ** 1.48
          : 0.015 + 0.062 * next() ** 2;
        x = between(-0.47, 0.47) * width;
        y = between(-0.5, 0.5) * height;
        approaching = true;
        if ((next() < 0.54 || scene === "foam") && !thin) {
          x = (0.29 + 0.09 * drift + 0.12 * y + between(-0.14, 0.14)) * width;
          count =
            scene === "foam"
              ? 5 + Math.floor(7 * next())
              : 2 + Math.floor(4 * next());
          if (scene === "foam") {
            radius *= 1.48;
          }
        }
        z = thin ? between(1.13, 2.19) : between(0.79, 1.42);
        if (scene === "mix") {
          radius *= 1.57;
        }
        if (scene === "cloud" && !thin) {
          radius *= 1.16;
        }
      } else {
        // Shed a group across the active cross section of an inlet.
        const spread = lab ? 0.13 : 0.174;
        if (fromTop) {
          x = -0.262 * width + 0.183 * lateral + between(-spread, spread);
          y = -0.5 * height - radius - 0.01;
          if (x < -0.49 * width || next() < 0.17) {
            x = -0.5 * width - radius;
            y = between(-0.5, 0.03) * height;
          }
          radius *= scene === "needle" ? 0.78 : 0.91;
          inletU = 0.53;
          inletV = 0.57;
        } else {
          x = 0.263 * width + 0.151 * drift + between(-spread, spread);
          y = 0.5 * height + radius + 0.008;
          if (x > 0.48 * width) {
            x = 0.48 * width;
            y = 0.5 * height + 0.019;
          }
          if (next() < 0.32) {
            radius *= 1.58;
          } else {
            radius *= 1.31;
          }
          inletV = -0.63;
        }
        if (next() < (plume ? 0.59 : 0.38)) {
          count = 2 + Math.floor(4 * next());
          radius *= 0.89;
        }
        if (scene === "fold") {
          radius *= 0.91;
        }
        if (scene === "slant") {
          radius *= 1.32;
        }
        if (lab) {
          radius *= 1.31;
          z = between(0.95, 1.25);
        }
      }
      const first = drops.length;
      addGroup(x, y, z, radius, count, inletU, inletV);
      for (let j = first; j < drops.length; j++) {
        const bubble = drops[j];
        if (approaching) {
          bubble.entry = slow ? 0.038 : 0.025;
          bubble.w = between(-1.98, -0.6);
        }
        bubble.life = between(...(lifetime[scene] ?? normalLifetime));
      }
      return count;
    }

    return {
      prime,
      step,
      reset() {
        nextJet = state.time;
        burstClock = 0;
      },
    };
  }

  function targetCount(scene, load) {
    switch (scene) {
      case "foam":
        return 234;
      case "cloud":
        return clamp(1.52 * load, 53, 216);
      case "slant":
        return load * 1.31;
      case "mix":
        return max(0, load - 10) * 1.27;
      case "fold":
        return load * 1.17;
      default:
        return 0;
    }
  }

  // Tracer limit of the same drag law for subgrid inclusions.
  function createSpray({ state, settings, random, liquid }) {
    const { next, between } = random;
    const tracers = [];
    let pending = 0;

    function step(dt) {
      const { width, height, movement, baseLoad } = state;
      const { density } = settings;
      const goal = targetCount(movement, baseLoad) * sqrt(density);
      if (goal > 0) {
        pending += dt * (6.8 * goal + max(0, goal - tracers.length) * 25);
      } else {
        pending = 0;
      }
      while (pending >= 1 && tracers.length < 243) {
        pending--;
        const x = between(-0.502, 0.502) * width;
        const y = between(-0.5, 0.5) * height;
        tracers.push({
          x,
          y,
          r: (movement === "fold" ? 0.0048 : 0.0033) + 0.011 * next() ** 2.04,
          z: between(1.09, 2.6),
          u: 0,
          v: 0,
          age: 0,
          ttl: between(0.137, 0.49),
        });
      }
      pending = min(pending, 1);
      for (let i = tracers.length - 1; i >= 0; i--) {
        const tracer = tracers[i];
        const velocity = liquid.at(tracer.x, tracer.y);
        tracer.age += dt;
        tracer.u += 0.72 * (velocity[0] - tracer.u);
        tracer.v += 0.72 * (velocity[1] - tracer.v);
        tracer.x += dt * tracer.u;
        tracer.y += dt * tracer.v;
        tracer.z -= dt * 0.98;
        if (
          abs(tracer.x) > 0.54 * width ||
          abs(tracer.y) > 0.54 * height ||
          tracer.age > tracer.ttl ||
          tracer.z < 0.56
        ) {
          tracers[i] = tracers[tracers.length - 1];
          tracers.pop();
        }
      }
    }

    function draw({ expose }) {
      for (const b of tracers) {
        const r = (b.r * 1.83) / b.z;
        const s = clamp(1 + 0.027 * (b.u * b.u + b.v * b.v), 1, 2.76);
        const opacity =
          ramp(0, 0.022, b.age) * ramp(b.ttl, b.ttl - 0.045, b.age);
        expose({
          x: b.x,
          y: b.y,
          rx: r * s,
          ry: r / s,
          angle: Math.atan2(b.v, b.u),
          phase: 0,
          roughness: 0.14,
          focus: 0.32,
          alpha: opacity,
          lens: 0.72,
        });
      }
    }

    return {
      step,
      draw,
      reset() {
        tracers.length = 0;
        pending = 0;
      },
    };
  }

  // The optically dense part of an entrained foam raft is effectively a
  // planar packing. Use centres with soft contacts here, and reconstruct
  // the shared interfaces from the two smallest signed wall distances.
  // This avoids turning overlapping cavities into solid white smears.
  function createFroth({ state, settings, liquid, random, drive }) {
    const { next, between } = random;
    const { valves } = drive;
    const cells = [];
    let wasActive = false;
    let pending = 0;
    let alpha = 0;
    let nearest;
    let secondNearest;

    function reset() {
      cells.length = 0;
      wasActive = false;
      pending = alpha = 0;
    }

    function addCell(y) {
      const W = state.width;
      let r = 0.016 + 0.094 * next() ** 2.68;
      if (next() < 0.059) {
        r *= 1.46;
      }
      const x = (0.29 + between(-0.21, 0.22) + 0.15 * valves[1].a) * W;
      cells.push({ x, y, r, u: 0, v: -1.56, dx: 0, dy: 0, age: 0 });
    }

    function step(dt) {
      const { width: W, height: H, movement } = state;
      const { density, tensionFactor, viscFactor } = settings;
      const active = movement === "foam";
      if (!active && !cells.length) {
        return;
      }
      if (!wasActive && active) {
        const n = 93 * sqrt(density);
        for (let i = 0; i < n; i++) {
          addCell(between(-0.54, 0.56) * H);
        }
      }
      alpha = clamp(alpha + (active ? 14 : -11) * dt);
      if (alpha === 0) {
        reset();
        return;
      }
      wasActive = active;
      if (active) {
        pending += (146 + 83 * valves[4].a) * dt * sqrt(density);
      }
      while (pending > 1 && cells.length < 175) {
        addCell(0.56 * H);
        pending--;
      }
      pending = min(pending, 1);
      for (let i = cells.length - 1; i >= 0; i--) {
        const cell = cells[i];
        if (
          cell.y < -0.76 * H ||
          cell.y > 0.91 * H ||
          abs(cell.x) > 0.72 * W ||
          cell.age > 1.28
        ) {
          cells[i] = cells[cells.length - 1];
          cells.pop();
        }
      }
      for (const cell of cells) {
        const flow = liquid.at(cell.x, cell.y);
        const squeeze = clamp(
          0.27 + 0.14 * valves[1].a + 0.13 * valves[3].a,
          0.05,
          0.44,
        );
        cell.dx = 47 * (W * squeeze - cell.x) + 3.3 * flow[0] - 6 * cell.u;
        cell.dy = -12.4 + 3.3 * flow[1] - 5.8 * cell.v;
        cell.age += dt;
      }
      for (let i = 1; i < cells.length; i++) {
        const a = cells[i];
        for (let j = 0; j < i; j++) {
          const b = cells[j];
          const R = a.r + b.r;
          const x = b.x - a.x;
          const y = b.y - a.y;
          if (x * x + y * y >= R * R) {
            continue;
          }
          const dist = sqrt(x * x + y * y + 1e-10);
          const weight = (b.r * b.r) / (a.r * a.r + b.r * b.r);
          const k = 1540 * tensionFactor * (R / dist - 1);
          const ax = k * x - 15 * viscFactor * (b.u - a.u);
          const ay = k * y - 15 * viscFactor * (b.v - a.v);
          a.dx -= weight * ax;
          a.dy -= weight * ay;
          b.dx += (1 - weight) * ax;
          b.dy += (1 - weight) * ay;
        }
      }
      for (const cell of cells) {
        cell.u += dt * cell.dx;
        cell.v += dt * cell.dy;
        cell.x += dt * cell.u;
        cell.y += dt * cell.v;
      }
    }

    function draw({ width, height, scale: S, ink }) {
      if (!alpha) {
        return;
      }
      const N = width * height;
      if (!nearest || nearest.length !== N) {
        nearest = new Float32Array(N);
        secondNearest = new Float32Array(N);
      }
      nearest.fill(1);
      secondNearest.fill(1);
      for (const cell of cells) {
        const x = width * 0.5 + S * cell.x;
        const y = height * 0.5 + S * cell.y;
        const r = S * cell.r;
        const rad = r + 0.049 * S;
        const x0 = max(0, Math.floor(x - rad));
        const x1 = min(width, Math.ceil(x + rad));
        const y0 = max(0, Math.floor(y - rad));
        const y1 = min(height, Math.ceil(y + rad));
        for (let j = y0; j < y1; j++) {
          const yy = (j - y) * (j - y);
          for (let i = x0, k = j * width + x0; i < x1; i++, k++) {
            const d = (sqrt(yy + (i - x) * (i - x)) - r) / S;
            if (d < nearest[k]) {
              secondNearest[k] = nearest[k];
              nearest[k] = d;
            } else if (d < secondNearest[k]) {
              secondNearest[k] = d;
            }
          }
        }
      }
      for (let i = 0; i < N; i++) {
        if (nearest[i] > 0.044) {
          continue;
        }
        const d = min(
          abs(nearest[i]),
          0.5 * (secondNearest[i] - nearest[i]) + 0.58 * max(nearest[i], 0),
        );
        const border =
          287 * ramp(0.027, 0.008, d) * ramp(0.044, 0.022, nearest[i]);
        const transmitted = ink[i] * mix(1, 0.32, ramp(0, -0.021, nearest[i]));
        ink[i] = mix(ink[i], max(border, transmitted), alpha);
      }
    }
    return { step, draw, reset };
  }

  // A separate small raft appearing around 09:01.
  function createRaft({ state, settings, random, liquid }) {
    const { between } = random;
    let cluster = null;

    function start(length) {
      const { width: W, height: H } = state;
      const { density } = settings;
      cluster = {
        age: 0,
        length,
        x: 0.87 * W,
        y: between(-0.09, 0.09) * H,
        u: (-0.92 * W) / length,
        v: 0,
        phase: between(0, TAU),
        grains: [],
      };
      for (let j = 0; j < 17 * sqrt(density); j++) {
        const r = j < 3 ? 0.202 : between(0.013, 0.045);
        cluster.grains.push({
          r,
          vx: 0,
          vy: 0,
          q: 0,
          x: between(-0.2, 0.19),
          y: between(-0.16, 0.16),
          ph: between(0, TAU),
        });
      }
    }

    function step(dt) {
      const { width: W } = state;
      if (!cluster) {
        return;
      }
      const raft = cluster;
      raft.age += dt;
      if (raft.age > raft.length + 0.11) {
        cluster = null;
        return;
      }
      const field = liquid.at(raft.x, raft.y, 1, true);
      const ux = field[0];
      const uy = field[1];
      raft.u += dt * ((ux - raft.u) * 3.75 - (3.6 * W) / raft.length);
      raft.v += dt * ((uy - raft.v) * 3.75 - 3 * raft.y);
      raft.x += dt * raft.u;
      raft.y += dt * raft.v;
      const grains = raft.grains;
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 0; i < grains.length; i++) {
          const a = grains[i];
          if (pass === 0) {
            const flow = liquid.at(raft.x + a.x, raft.y + a.y, 1, true);
            a.vx += dt * (5 * (flow[0] - ux - a.vx) - 11 * a.x);
            a.vy += dt * (5 * (flow[1] - uy - a.vy) - 9 * a.y);
            a.x += a.vx * dt;
            a.y += a.vy * dt;
            a.q +=
              dt * 16 * (clamp(0.071 * (flow[7] - flow[4]), -0.23, 0.22) - a.q);
          }
          for (let j = 0; j < i; j++) {
            const b = grains[j];
            const x = b.x - a.x;
            const y = b.y - a.y;
            const d = x * x + y * y;
            if (d >= (b.r + a.r) ** 2 || d < 0.0000001) {
              continue;
            }
            const w = (b.r * b.r) / (a.r * a.r + b.r * b.r);
            const k = 0.8 * ((a.r + b.r) / sqrt(d) - 1);
            a.x -= x * w * k;
            a.y -= y * w * k;
            b.x += x * (1 - w) * k;
            b.y += y * (1 - w) * k;
          }
          a.x = clamp(a.x, -0.34 + a.r, 0.34 - a.r);
          a.y = clamp(a.y, -0.52 + a.r, 0.52 - a.r);
        }
      }
    }

    function draw({ expose }) {
      const raft = cluster;
      if (!raft) {
        return;
      }
      const fade =
        ramp(0, 0.063, raft.age) *
        ramp(raft.length + 0.11, raft.length, raft.age);
      for (const a of raft.grains) {
        const v = a.r;
        const large = v > 0.1;
        expose({
          x: raft.x + a.x,
          y: raft.y + a.y,
          rx: v * exp(a.q),
          ry: v * exp(-a.q),
          angle: 1.57,
          phase: a.ph + a.q,
          roughness: large ? 0.91 : 0.38,
          focus: 0.14,
          alpha: fade,
          lens: large ? 0.62 : 0.5,
        });
      }
    }
    return {
      start,
      step,
      draw,
      reset() {
        cluster = null;
      },
    };
  }

  // ── 薄膜とその接合部 ──

  const emissionDelay = {
    fold: [0.058, 0.132],
    slant: [0.28, 0.73],
    foam: [0.14, 0.38],
    cloud: [0.29, 0.78],
  };

  // Thin sheets in the near focal layer. Each is an open material curve;
  // adjacent elements exchange tangential momentum, while the surface
  // tension force is the difference of the two unit tangents. A stretching
  // element thins because it carries a fixed amount of fluid.
  function createSheets({ state, settings, random, liquid, bubbles }) {
    const { next, between, sign } = random;
    const { drops, add } = bubbles;
    const fronts = [];
    let delay = 0;

    function startFold() {
      delay = 0;
    }

    function newFilm(fold, slant) {
      const { width: W, height: H, cycle } = state;
      const n = 62;
      const wide = fold && next() < (cycle ? 0.22 : 0.66);
      const span = (wide ? W : H) * 2.08;
      const cross = wide ? H : W;
      let signX;
      if (wide) {
        signX = sign();
      } else {
        signX = next() < 0.74 ? -1 : 1;
      }
      const phase = between(-0.24, 0.24);
      const slope = wide ? between(-0.17, 0.18) : between(0.14, 0.98);
      const speed = signX * between(3.25, 7.22) * (slant ? 1.25 : 1);
      const origin = -signX * (cross * 0.5 + 0.12);
      const ds = (span / n) * sqrt(1 + slope * slope);
      const thick =
        (wide ? between(0.0035, 0.012) : between(0.009, 0.026)) *
        (cycle ? 1.56 : 1);
      const sheet = {
        n,
        ds,
        thick,
        age: 0,
        life: (cross + 0.98) / abs(speed),
        A: between(-1, 1),
        rate: between(0.41, 1.29),
        fragile: !fold && next() < 0.56,
      };
      for (const k of ["x", "y", "u", "v", "tx", "ty", "l", "th", "neck"]) {
        sheet[k] = new Float32Array(n + 1);
      }
      const bias = between(-0.64, 0.64);
      const tilt = between(-0.27, 0.27);
      let jitter = 0;
      for (let j = 0; j <= n; j++) {
        const q = j / n - 0.5;
        const d = q * span;
        jitter = 0.91 * jitter + between(-0.011, 0.011);
        const X = origin + slope * d + phase * (4 * q * q - 1) + jitter;
        const U = speed * (1 + tilt * q * 2);
        sheet.x[j] = wide ? d : X;
        sheet.y[j] = wide ? X : d;
        sheet.u[j] = wide ? bias : U;
        sheet.v[j] = wide ? U : bias;
        sheet.th[j] = thick * between(0.86, 1.15);
      }
      fronts.push(sheet);
    }

    function step(dt) {
      const { movement, width: W, height: H } = state;
      const { tensionFactor, viscFactor } = settings;
      const interval = emissionDelay[movement];
      delay -= dt;
      if (interval && delay <= 0 && fronts.length < 6) {
        newFilm(movement === "fold", movement === "slant");
        delay = between(...interval);
      }
      for (let k = fronts.length - 1; k >= 0; k--) {
        const sheet = fronts[k];
        const { n, ds, x, y, u, v, l, tx, ty, th, neck } = sheet;
        sheet.age += dt;
        if (sheet.age >= sheet.life) {
          fronts.splice(k, 1);
          continue;
        }
        for (let i = 0; i < n; i++) {
          const dx = x[i + 1] - x[i];
          const dy = y[i + 1] - y[i];
          const r = sqrt(dx * dx + dy * dy + 1e-10);
          l[i] = r;
          tx[i] = dx / r;
          ty[i] = dy / r;
          const e = r / ds;
          const film =
            (sheet.thick * clamp(1 / e, 0.19, 1.76)) / (1 + 0.63 * sheet.age);
          th[i] += min(0.95, 44 * dt) * (film - th[i]);
          neck[i] = max(
            0,
            neck[i] + dt * (e > (sheet.fragile ? 1.96 : 2.82) ? 1 : -0.9),
          );
          if (
            neck[i] > 0.044 &&
            neck[i] - dt <= 0.044 &&
            abs(x[i]) < W * 0.5 &&
            abs(y[i]) < H * 0.5 &&
            drops.length < 218
          ) {
            const bubble = add(
              x[i],
              y[i],
              0.87,
              clamp(1.61 * sqrt(ds * th[i]), 0.009, 0.044),
            );
            if (bubble) {
              bubble.u = u[i] * bubble.z;
              bubble.v = v[i] * bubble.z;
              bubble.life = 0.31;
            }
          }
        }
        const c2 = min(1.73 * tensionFactor, 0.14 * (ds / dt) ** 2);
        for (let i = 0; i <= n; i++) {
          const j = max(0, i - 1);
          const h = min(n - 1, i);
          const q = liquid.at(x[i], y[i]);
          const dx = clamp(q[0], -11, 11) - u[i];
          const dy = clamp(q[1], -11, 11) - v[i];
          const nX = (ty[j] + ty[h]) * 0.5;
          const nY = -(tx[j] + tx[h]) * 0.5;
          const norm = dx * nX + dy * nY;
          const forceA = clamp(c2 * (1 + 1.38 * (l[h] / ds - 1)), 0.04, 5);
          const forceB = clamp(c2 * (1 + 1.38 * (l[j] / ds - 1)), 0.04, 5);
          const fx = (forceA * tx[h] - forceB * tx[j]) / ds;
          const fy = (forceA * ty[h] - forceB * ty[j]) / ds;
          const press =
            5.22 * sheet.A + norm * (3.45 + 0.09 * abs(norm)) * sheet.rate;
          const mu = 11.4 * sqrt(viscFactor);
          let du = fx + 0.29 * dx + press * nX;
          let dv = fy + 0.29 * dy + press * nY;
          if (i > 0 && i < n) {
            du += mu * (u[i - 1] + u[i + 1] - 2 * u[i]);
            dv += mu * (v[i - 1] + v[i + 1] - 2 * v[i]);
          }
          if (i % 4 === 0) {
            liquid.force(
              x[i],
              y[i],
              -press * nX * 0.31,
              -press * nY * 0.31,
              2.15 * ds,
            );
          }
          u[i] += dt * du;
          v[i] += dt * dv;
        }
        for (let i = 0; i <= n; i++) {
          x[i] += dt * u[i];
          y[i] += dt * v[i];
        }
      }
    }

    return {
      fronts,
      startFold,
      step,
      reset() {
        fronts.length = 0;
        delay = 0;
      },
    };
  }

  // Where three membranes meet, track one junction in the foreground.
  // The changing pressure of each adjoining cell sets the curvature in the renderer.
  function createJunction(state, random, liquid) {
    const { sign, between } = random;
    let cell = null;

    function start(duration) {
      const side = sign();
      const orientation = sign();
      cell = {
        x: between(-0.4, 0.4) * state.width,
        y: -0.68 * state.height * side,
        side,
        u: between(-0.38, 0.38),
        v: 1.65 * side,
        rot: (orientation > 0 ? 0 : Math.PI) + between(-0.68, 0.68),
        w: between(-0.42, 0.42),
        duration,
        a: 0,
      };
    }

    function step(dt) {
      if (!cell) {
        return;
      }
      if (state.movement !== "fork") {
        cell.a -= dt * 8;
        if (cell.a <= 0) {
          cell = null;
        }
        return;
      }
      const { elapsed, height } = state;
      const hold =
        ramp(0.18, 0.56, elapsed) *
        (1 - ramp(cell.duration - 0.61, cell.duration - 0.14, elapsed));
      cell.v += (cell.side * height * (2.25 - 2.04 * hold) - cell.v) * dt * 7;
      const field = liquid.at(cell.x, cell.y, 1, true);
      cell.u += dt * (2.5 * field[0] - 1.77 * cell.u);
      cell.w += dt * (0.53 * (field[6] - field[5]) - 2.78 * cell.w);
      cell.y += (cell.v + 0.52 * field[1]) * dt;
      cell.x += dt * cell.u;
      cell.rot += dt * cell.w;
      cell.a = ramp(0, 0.11, elapsed);
    }
    return {
      start,
      step,
      reset() {
        cell = null;
      },
      get cell() {
        return cell;
      },
    };
  }

  // Keep the random stream and scratch buffers private to this playback.
  // A seek resets the sequence from the time at the start of the preroll.
  function createMembranes({ state, settings, liquid, drive }) {
    const list = [];
    const crest = new Float32Array(4096);
    const model = { state, settings, liquid, drive, rand, addPolygon, list };
    let seed, refill, feed;

    function rand(a = 0, b = 1) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return a + ((b - a) * (seed >>> 0)) / 4294967296;
    }

    function addPolygon(n, x, y, rx, ry, u, v, style) {
      const body = createPolygon(rand, n, x, y, rx, ry, u, v, style);
      list.push(body);
      return body;
    }

    function begin(style) {
      list.length = 0;
      model.bed = [];
      model.kind = style;
      model.wait = 0;
      model.age = 0;
      model.gas = 0;
      refill = 0;
      feed = 0;
      model.pool = null;
      model.resting =
        style === "ring" &&
        !settings.mode &&
        state.playhead >= 332.35 &&
        state.playhead < 340.02;
    }

    function reset() {
      seed = Math.floor(state.time * 10723) ^ 0x4b287ec1 || 1;
      model.power = 0;
      begin(null);
    }

    function step(dt, level, style, elapsed) {
      if (level <= 0.002) {
        model.kind = null;
        model.power = 0;
        return;
      }
      const fresh = model.kind !== style;
      if (fresh) {
        begin(style);
      }
      model.power = level;
      model.age += dt;
      model.wait -= dt;
      refill -= dt;
      if (refill <= 0) {
        feed = rand(-1.3, 1.3);
        refill = rand(0.21, 0.74);
      }
      model.gas += dt * 4.2 * (feed - model.gas);

      // Paired cells first move under the previous impulse. Contact and
      // entrainment then deposit the reactions for the next step.
      if (style === "pair") {
        if (fresh) {
          if (!settings.mode) {
            seed = 0x390ac41;
          }
          chargePair(model);
        }
        for (const body of list) {
          integrate(model, body, dt);
        }
        applyContact(list[0], list[1]);
        entrain(model, dt);
        return;
      }
      if (style === "pool") {
        advanceReservoir(
          model,
          dt,
          Number.isFinite(elapsed) ? elapsed : model.age,
        );
      } else if (
        !list.length ||
        (style === "ring" &&
          !model.resting &&
          model.wait <= 0 &&
          list.length < 3)
      ) {
        spawn(model, style, fresh);
      }

      // Independent cells resolve collisions before integration. Traverse
      // backwards so that removing a cell never skips the following one.
      for (let i = 1; i < list.length; i++) {
        for (let j = 0; j < i; j++) {
          applyContact(list[i], list[j]);
        }
      }
      const { width: W, height: H } = state;
      for (let i = list.length - 1; i >= 0; i--) {
        const b = list[i];
        integrate(model, b, dt);
        const invalid =
          !(b.area > 0.18 * b.ref && b.area < 5 * b.ref) ||
          b.length > 15 * sqrt(b.area);
        const outside =
          b.age > 0.18 &&
          (b.x0 > W * 0.54 ||
            b.x1 < -0.54 * W ||
            b.y0 > H * 0.54 ||
            b.y1 < -0.54 * H);
        if (invalid || outside) {
          list.splice(i, 1);
          continue;
        }
        if (b.style === "detached" && model.pool && meetColumn(model, b, dt)) {
          list.splice(i, 1);
          continue;
        }
        if (b.beads.length) {
          advanceSatellites(model, b, dt);
        }
      }
    }

    function draw(surface) {
      drawMembranes(model, surface);
    }

    function post(surface, negative) {
      postReservoir(model, surface, negative, crest);
    }

    function inspect() {
      return { kind: model.kind, list, bed: model.bed };
    }

    reset();
    return { reset, step, draw, post, inspect };
  }

  // Lagrangian cross sections in the near focal plane. A membrane is a
  // closed polygon, with mass, velocity and liquid traction on every node.
  // Increasing gas content changes pressure, never the coordinates directly.
  // Each cell stores node positions X/Y, velocities U/V and forces F/G.
  // L stores edge lengths and A/B the corresponding unit tangent vectors.
  function createPolygon(rand, n, x, y, rx, ry, u, v, style) {
    const b = { n, x, y, style, u, v, age: 0, beads: [], z: rand(0.61, 1.17) };
    for (const key of [
      "X",
      "Y",
      "U",
      "V",
      "L",
      "A",
      "B",
      "F",
      "G",
      "stress",
      "film",
      "tmpX",
      "tmpY",
      "tmpU",
      "tmpV",
    ]) {
      b[key] = new Float32Array(n);
    }
    const taper = rand(-0.073, 0.073);
    const dent = rand(-0.049, 0.049);
    const skew = rand(-0.14, 0.14);
    const bulge = { column: 0.53, wall: 0.36 }[style] ?? 0.032;
    // This shape is used solely for the initial gas charge.
    for (let i = 0; i < n; i++) {
      const c = cos((i * TAU) / n);
      const s = sin((i * TAU) / n);
      const d = 1 + dent * (4 * s * s - 3) * s;
      b.X[i] = x + rx * c * (1 + bulge * s * s + taper * s) * d + skew * s * rx;
      b.Y[i] = y + ry * s * (1 + (style === "wall" ? 0.29 : 0) * c * c) * d;
      b.U[i] = u + rand(-0.03, 0.03);
      b.V[i] = v + rand(-0.03, 0.03);
      b.film[i] = rand(0.97, 1.03);
    }
    measure(b);
    remesh(b);
    measure(b);
    b.ref = b.mass = b.area;
    b.radius = sqrt(b.ref / Math.PI);
    b.gamma = min(1.32, 6.8 * b.radius);
    b.r = rx;
    return b;
  }

  // Integrate the oriented area, first moments and normal flux in one pass.
  function measure(b) {
    const { n, X, Y, U, V, L, A, B } = b;
    let perimeter = 0;
    let twiceArea = 0;
    let momentX = 0;
    let momentY = 0;
    let momentumX = 0;
    let momentumY = 0;
    let twiceFlux = 0;
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const dx = X[j] - X[i];
      const dy = Y[j] - Y[i];
      const length = sqrt(dx * dx + dy * dy + 1e-14);
      L[i] = length;
      A[i] = dx / length;
      B[i] = dy / length;
      const cross = X[i] * Y[j] - X[j] * Y[i];
      twiceArea += cross;
      perimeter += length;
      momentX += cross * (X[i] + X[j]);
      momentY += cross * (Y[i] + Y[j]);
      momentumX += (U[j] + U[i]) * length;
      momentumY += (V[j] + V[i]) * length;
      twiceFlux += dy * (U[i] + U[j]) - dx * (V[i] + V[j]);
      x0 = min(x0, X[i]);
      x1 = max(x1, X[i]);
      y0 = min(y0, Y[i]);
      y1 = max(y1, Y[i]);
    }
    b.area = 0.5 * twiceArea;
    b.length = perimeter;
    b.x = momentX / (3 * twiceArea);
    b.y = momentY / (3 * twiceArea);
    b.u = (0.5 * momentumX) / perimeter;
    b.v = (0.5 * momentumY) / perimeter;
    b.flux = 0.5 * twiceFlux;
    b.x0 = x0;
    b.x1 = x1;
    b.y0 = y0;
    b.y1 = y1;
  }

  // Uniform arc-length redistribution prevents artificial accumulation
  // of mass at a meniscus tip. Project back to the pre-remesh area.
  function remesh(b) {
    const { n, X, Y, U, V, L, tmpX, tmpY, tmpU, tmpV } = b;
    let segment = 0;
    let offset = 0;
    let area = 0;
    for (let i = 0; i < n; i++) {
      const distance = (i * b.length) / n;
      while (segment < n - 1 && offset + L[segment] < distance) {
        offset += L[segment++];
      }
      const j = (segment + 1) % n;
      const fraction = (distance - offset) / L[segment];
      tmpX[i] = X[segment] + fraction * (X[j] - X[segment]);
      tmpY[i] = Y[segment] + fraction * (Y[j] - Y[segment]);
      tmpU[i] = U[segment] + fraction * (U[j] - U[segment]);
      tmpV[i] = V[segment] + fraction * (V[j] - V[segment]);
      if (i) {
        area += tmpX[i - 1] * tmpY[i] - tmpX[i] * tmpY[i - 1];
      }
    }
    area += tmpX[n - 1] * tmpY[0] - tmpX[0] * tmpY[n - 1];
    const ratio = sqrt(clamp((2 * b.area) / area, 0.98, 1.02));
    for (let i = 0; i < n; i++) {
      X[i] = b.x + (tmpX[i] - b.x) * ratio;
      Y[i] = b.y + (tmpY[i] - b.y) * ratio;
      U[i] = tmpU[i];
      V[i] = tmpV[i];
    }
  }

  // Extreme intersection with the vertical line at x on the requested side.
  function crossing(b, x, side) {
    let edge = -Infinity;
    for (let i = 0; i < b.n; i++) {
      const j = (i + 1) % b.n;
      if (b.X[i] < x === b.X[j] < x) {
        continue;
      }
      const a = (x - b.X[i]) / (b.X[j] - b.X[i]);
      edge = max(edge, side * mix(b.Y[i], b.Y[j], a));
    }
    return Number.isFinite(edge) ? edge * side : NaN;
  }

  // Each shape enters with its own initial volume, velocity and attached foam.
  function spawn(model, style, first) {
    const { state, rand, addPolygon, resting } = model;
    const { width: W, height: H } = state;
    if (style === "ring") {
      const dir = rand() < 0.7 ? 1 : -1;
      const r = (resting ? 0.263 : rand(0.08, 0.253)) * min(1, W);
      const speed = rand(0.58, 1.66) * dir;
      const b = addPolygon(
        48,
        rand(-0.08, 0.08) * W,
        -dir * (first ? 0.39 * H : 0.54 * H + r),
        r,
        r * 1.13,
        rand(-0.14, 0.14),
        speed,
        style,
      );
      b.drive = resting ? 0 : speed * 2.7;
      model.wait = (r * 2 + 0.09) / abs(speed) + rand(0.04, 0.46);
    } else if (style === "column") {
      const dir = rand() < 0.53 ? -1 : 1;
      const w = min(W, 1.61) * rand(0.173, 0.244);
      const b = addPolygon(
        112,
        rand(-0.047, 0.04),
        -dir * 0.78 * H,
        w,
        0.73 * H,
        0,
        dir * 1.72 * H,
        style,
      );
      b.drive = dir;
      b.width = w;
      b.limit = rand(1.76, 2.8);
      b.compress = rand(0.73, 1.15);
      b.gasRate = rand(1.24, 2.34);
      b.valve = rand(1.77, 3.54);
    } else {
      const dir = rand() < 0.5 ? -1 : 1;
      const h = rand(0.36, 0.75) * max(1, 0.71 * H);
      const w = h * rand(0.76, 1.39) * min(1, W * 0.84);
      const b = addPolygon(
        104,
        -dir * (first ? 0.34 : 0.54) * W,
        rand(-0.35, 0.41) * H,
        w,
        h,
        dir * rand(0.94, 1.68),
        rand(-0.76, 0.76),
        style,
      );
      b.drive = dir * rand(1.38, 2.92);
      b.transverse = rand(-1.8, 1.8);
      // Gas leaves clusters on the advancing side. Its largest beads
      // are separated by a few much smaller drops of entrained foam.
      for (let k = 0; k < 4; k++) {
        let pos = (dir === 1 ? 0 : 0.5) + k * 0.25 + rand(-0.141, 0.033);
        let last = 0;
        for (let j = 0, n = rand(4, 11); j < n; j++) {
          const r =
            j === 2 && rand() < 0.73 ? rand(0.052, 0.116) : rand(0.011, 0.042);
          pos += ((r + last) * 0.96) / b.length;
          b.beads.push({
            pos,
            v: rand(-0.04, 0.04),
            r,
            lens: rand(0.6, 1.1),
            f: 0,
          });
          last = r;
        }
      }
    }
  }

  const dampingByStyle = { wall: 2.34, column: 2.12 };

  function integrate(model, b, dt) {
    const { state, settings, liquid, drive, rand, gas, pool, resting, age } =
      model;
    const { width: W, height: H } = state;
    const { tensionFactor, viscFactor } = settings;
    const { n, X, Y, U, V, L, A, B, F, G, style } = b;
    const ds = b.length / n;
    // CFL bound for the capillary wave speed of the discrete line mass.
    const gamma = min(b.gamma * sqrt(tensionFactor), 0.33 * (ds / dt) ** 2);
    let lateral = 0;
    let axial = 0;
    let mobility = 0.44;
    let external = 0;
    let confinement = 0;
    if (style === "column") {
      // Gas flows down a pressure gradient. As gas enters, the external
      // confinement is relaxed and the column expands sideways.
      if (b.age > b.valve) {
        b.limit = b.limit > 1.65 ? rand(0.79, 1.34) : rand(1.93, 2.97);
        b.valve += b.limit > 1.65 ? rand(1.06, 3.03) : rand(0.65, 1.57);
      }
      b.gasRate +=
        dt * (5.8 * (b.limit - b.mass / b.ref) - 3.55 * b.gasRate + gas);
      b.mass = clamp(
        b.mass + b.ref * b.gasRate * dt,
        b.ref * 0.78,
        b.ref * 3.25,
      );
      b.width =
        b.r * sqrt(b.mass / b.ref) * (1 + clamp(0.11 * gas, -0.19, 0.22));
      confinement = (b.compress * gamma) / b.width ** 3;
      axial = clamp(-3.7 * b.y * H + 0.23 * b.drive + 0.62 * gas, -2.2, 2.2);
      lateral = -1.2 * b.x;
      mobility = 0.19;
    } else if (style === "detached") {
      // A single buoyant cell is arrested by the counterflow. The
      // downward impulse of the inlet holds it near the lower edge.
      mobility = 0.21;
      lateral = -21 * b.x;
      axial =
        H * (-2.1 + 8.15 * pool.feed - 6.4 * ramp(0.2, 0.7, b.age)) -
        43 * b.y -
        7.8 * b.v;
      confinement = 34.6 * gamma;
    } else if (style === "pair") {
      // Cross-stream compression from the enclosing flow, stronger on
      // the upstream side. The pressure balance sets the actual shape.
      lateral = 0.55 * drive.gradX;
      axial = -1.32 * b.y + 0.17 * gas;
      mobility = 1;
    } else if (style === "wall") {
      lateral = b.drive;
      axial = b.transverse + gas;
      mobility = 0.63;
    } else {
      // The long isolated hold is a pocket of recirculating fluid.
      const capture = resting ? 1 - ramp(6.48, 7.24, age) : 0;
      lateral = -(3 + 11 * capture) * b.x;
      axial =
        b.drive +
        0.29 * gas +
        capture * (-11 * b.y + 1.1 * gas) +
        (resting ? 6 * (1 - capture) : 0);
      confinement = (capture * 2.3 * gamma) / b.radius ** 3;
      mobility = resting ? 0.29 : 0.47;
    }
    const damping = (dampingByStyle[style] ?? 2.88) * viscFactor ** 0.25;
    for (let i = 0; i < n; i++) {
      const sample = liquid.at(
        clamp(X[i], -W * 0.496, W * 0.496),
        clamp(Y[i], -H * 0.496, H * 0.496),
        b.z,
      );
      const u = sample[0];
      const v = sample[1];
      const m =
        style === "pair" ? 1 : mobility / (1 + 0.21 * sqrt(u * u + v * v));
      const x = X[i];
      if (style === "pair") {
        G[i] -= 1.18 * (X[i] - b.x) * b.y;
      }
      const ext = confinement * x * x;
      b.stress[i] = ext;
      external += ext * 0.5 * (L[i] + L[(i + n - 1) % n]);
      F[i] += lateral + damping * (u * m - U[i]);
      G[i] += axial + damping * (v * m - V[i]);
      // Transfer a fraction of the normal traction to the carrier.
      if ((i & 3) === 0) {
        const j = (i + n - 1) % n;
        const nx = 0.5 * (B[i] + B[j]);
        const ny = -0.5 * (A[i] + A[j]);
        const traction = damping * ((U[i] - m * u) * nx + (V[i] - m * v) * ny);
        liquid.force(
          X[i],
          Y[i],
          nx * traction * 0.48,
          ny * traction * 0.48,
          clamp(4.5 * ds, 0.071, 0.168),
        );
      }
    }
    // Planar Young-Laplace balance: average curvature is 2π/perimeter.
    // A compressible gas law supplies the area restoring pressure, and
    // flux through the contour damps the breathing mode.
    const p =
      (TAU * gamma + external) / b.length +
      max(style === "pair" ? 54 : 11, (5.4 * gamma) / b.radius) *
        clamp(b.mass / b.area - 1, -0.54, 0.82) -
      (5 * b.flux) / b.length;
    for (let i = 0; i < n; i++) {
      const prev = (i + n - 1) % n;
      const next = (i + 1) % n;
      const inv = 2 / (L[i] + L[prev]);
      const nx = (Y[next] - Y[prev]) * 0.5 * inv;
      const ny = (X[prev] - X[next]) * 0.5 * inv;
      // Difference of unit tangents divided by dual-cell arc length is
      // the curvature vector. Conserve equal node spacing tangentially.
      const stretch = 0.48 * gamma * (L[i] - L[prev]) * inv * inv;
      const relative = nx * (U[i] - b.u) + ny * (V[i] - b.v);
      const normal = p - b.stress[i] - 1.56 * relative;
      F[i] +=
        normal * nx +
        gamma * (A[i] - A[prev]) * inv -
        stretch * ny +
        12 * (U[prev] + U[next] - 2 * U[i]);
      G[i] +=
        normal * ny +
        gamma * (B[i] - B[prev]) * inv +
        stretch * nx +
        12 * (V[prev] + V[next] - 2 * V[i]);
      b.film[i] += (clamp(ds * inv, 0.62, 1.47) - b.film[i]) * dt * 9;
    }
    for (let i = 0; i < n; i++) {
      U[i] += dt * clamp(F[i], -140, 140);
      V[i] += dt * clamp(G[i], -140, 140);
      X[i] += U[i] * dt;
      Y[i] += V[i] * dt;
      F[i] = 0;
      G[i] = 0;
    }
    b.age += dt;
    measure(b);
    if (b.area > 0) {
      remesh(b);
      measure(b);
    }
  }

  // The attached foam slides down local tangential stress. Meniscus
  // repulsion keeps a finite spacing between neighbouring satellites.
  function advanceSatellites({ state, liquid }, b, dt) {
    const { width: W, height: H } = state;
    for (const p of b.beads) {
      const i = (((p.pos + 100) % 1) * b.n) | 0;
      const flow = liquid.at(
        clamp(b.X[i], -0.49 * W, 0.49 * W),
        clamp(b.Y[i], -0.49 * H, 0.49 * H),
        b.z,
      );
      p.f =
        1.66 * ((flow[0] - b.U[i]) * b.A[i] + (flow[1] - b.V[i]) * b.B[i]) -
        7 * p.v;
    }
    for (let i = 0; i < b.beads.length; i++) {
      for (let j = 0; j < i; j++) {
        const a = b.beads[i];
        const c = b.beads[j];
        let d = a.pos - c.pos;
        d = (d - Math.round(d)) * b.length;
        const overlap = (a.r + c.r) * 0.96 - abs(d);
        if (overlap <= 0) {
          continue;
        }
        const push = 460 * overlap * Math.sign(d) - 5 * (a.v - c.v);
        a.f += push;
        c.f -= push;
      }
    }
    for (const p of b.beads) {
      p.v = clamp(p.v + dt * p.f, -0.6, 0.6);
      p.pos += (dt * p.v) / b.length;
    }
  }

  // Pressure equilibration across a thin intervening liquid layer.
  // A local penalty on facing elements flattens touching caps. The
  // partition of the contact plane depends on relative enclosed area.
  function applyContact(a, b) {
    if (a.x1 < b.x0 || b.x1 < a.x0 || a.y1 < b.y0 || b.y1 < a.y0) {
      return;
    }
    let nx = b.x - a.x;
    let ny = b.y - a.y;
    const d = sqrt(nx * nx + ny * ny + 1e-9);
    nx /= d;
    ny /= d;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < a.n; i++) {
      hi = max(hi, nx * a.X[i] + ny * a.Y[i]);
    }
    for (let j = 0; j < b.n; j++) {
      lo = min(lo, nx * b.X[j] + ny * b.Y[j]);
    }
    if (lo >= hi) {
      return;
    }
    const plane = (a.radius * hi + b.radius * lo) / (a.radius + b.radius);
    // A pressure impulse through the gas transfers part of the impact
    // to the far wall. The residual load dents only the contact patch.
    const closing = nx * (a.u - b.u) + ny * (a.v - b.v);
    const impulse = min(75, 580 * (hi - lo) + 17 * max(0, closing));
    for (const body of [a, b]) {
      const sign = body === a ? 1 : -1;
      const push =
        (sign * impulse * (body === a ? b.area : a.area)) / (a.area + b.area);
      for (let i = 0; i < body.n; i++) {
        body.F[i] -= nx * push;
        body.G[i] -= ny * push;
        const depth = sign * (nx * body.X[i] + ny * body.Y[i] - plane) + 0.002;
        if (depth <= 0) {
          continue;
        }
        const dv =
          sign *
          (nx * (body.U[i] - 0.5 * (a.u + b.u)) +
            ny * (body.V[i] - 0.5 * (a.v + b.v)));
        const kick = sign * min(45, 720 * depth + 17 * max(0, dv));
        body.F[i] -= nx * kick;
        body.G[i] -= ny * kick;
      }
    }
  }

  // Closest segment of a moving closed perimeter. A bead can follow the
  // edge, squeeze its neighbours or escape the gap in any direction.
  function applyRimContact(p, b, dt, impulse, tensionFactor) {
    const { X, Y, U, V, L, A, B, n } = b;
    if (
      p.x < b.x0 - p.r - 0.017 ||
      p.x > b.x1 + p.r + 0.017 ||
      p.y < b.y0 - p.r - 0.017 ||
      p.y > b.y1 + p.r + 0.017
    ) {
      return;
    }
    let best = Infinity;
    let k = 0;
    let s = 0;
    for (let i = 0; i < n; i++) {
      const dx = p.x - X[i];
      const dy = p.y - Y[i];
      const u = clamp(dx * A[i] + dy * B[i], 0, L[i]);
      const dist = (dx - u * A[i]) ** 2 + (dy - u * B[i]) ** 2;
      if (dist < best) {
        best = dist;
        k = i;
        s = u / L[i];
      }
    }
    const j = (k + 1) % n;
    const nx = B[k];
    const ny = -A[k];
    const gap = (p.x - X[k]) * nx + (p.y - Y[k]) * ny;
    const overlap = p.r + 0.009 - gap;
    if (overlap <= 0) {
      return;
    }
    const vn =
      (p.u - mix(U[k], U[j], s)) * nx + (p.v - mix(V[k], V[j], s)) * ny;
    // Distribute the position correction over a finite contact patch.
    // A large satellite displaces the interface more than a tiny one.
    const weight = (p.r * p.r) / (0.0017 + p.r * p.r);
    const dn = clamp(0.88 * overlap * (1 - 0.56 * weight), 0, 0.045);
    const yieldDepth = min(0.005, 0.51 * weight * overlap);
    const w = 1.15 + (0.82 * p.r) / L[k];
    for (let a = -5; a <= 6; a++) {
      const m = (k + n + a) % n;
      const load = yieldDepth * max(0, 1 - ((a - s) / w) ** 2) ** 2;
      b.tmpX[m] -= load * nx;
      b.tmpY[m] -= load * ny;
    }
    p.x += dn * nx;
    p.y += dn * ny;
    if (impulse) {
      const dv = clamp(23 * overlap * tensionFactor - 0.89 * vn, 0, 1.68);
      p.u += dv * nx;
      p.v += dv * ny;
      const recoil = min(23, ((0.57 * p.r * p.r) / (L[k] * dt)) * dv);
      b.F[k] -= (1 - s) * recoil * nx;
      b.G[k] -= (1 - s) * recoil * ny;
      b.F[j] -= s * recoil * nx;
      b.G[j] -= s * recoil * ny;
      p.ax -= dv * (nx * nx - ny * ny);
      p.ay -= dv * 2 * nx * ny;
    }
  }

  function beadRadius(index, rand) {
    if (index === 0) {
      return 0.101;
    }
    if (index < 6) {
      return rand(0.051, 0.068);
    }
    if (index < 16) {
      return rand(0.033, 0.048);
    }
    return rand(0.012, 0.03);
  }

  // Two full gas cells and a polydisperse layer of entrained bubbles.
  // The liquid sees the forces from both surfaces, including their backs.
  // Neither the thickness nor the edges of the gap are drawing primitives.
  function chargePair(model) {
    const { state, settings, rand, addPolygon, drive } = model;
    const { width: W, height: H } = state;
    const cx = 0.5 * W + 1.23;
    const cy = rand(0.018, 0.05);
    const speed = drive.pairInflow();
    const h = 0.63 * clamp(H, 1, 1.56);
    const top = addPolygon(
      144,
      cx - 0.037,
      cy - h,
      0.858,
      h,
      speed * 0.99,
      0.33,
      "pair",
    );
    const low = addPolygon(
      144,
      cx + 0.017,
      cy + h,
      0.902,
      h * 1.06,
      speed * 1.01,
      -0.235,
      "pair",
    );
    // Initial charge enters from outside the image. Set the initial
    // separation from the measured extremities of the closed surfaces.
    for (const b of [top, low]) {
      const side = b === top ? -1 : 1;
      const shift = cy + side * 0.172 - (side < 0 ? b.y1 : b.y0);
      for (let i = 0; i < b.n; i++) {
        b.Y[i] += shift;
        b.V[i] -= side * (b.X[i] - cx) * 0.26;
      }
      measure(b);
    }
    // Spawn in the actual free space between the two polygonal contours.
    // Packing is performed in descending order of radius.
    const count = Math.round(151 * sqrt(settings.density));
    const bed = [];
    model.bed = bed;
    for (let i = 0; i < count; i++) {
      const r = beadRadius(i, rand);
      for (let trial = 0; trial < 42; trial++) {
        const x =
          cx +
          (i === 0 ? rand(-0.48, -0.34) : rand(-0.814, i < 16 ? 0.026 : 0.136));
        const a = crossing(top, x, 1) + r + 0.004;
        const b = crossing(low, x, -1) - r - 0.004;
        if (!(b > a)) {
          continue;
        }
        const y = clamp(cy + rand(-0.54, 0.54), a, b);
        // A wetting layer on each surface carries small inclusions
        // farther downstream than those suspended in the middle.
        if (x < cx - 0.639 - 0.46 * abs(y - cy)) {
          continue;
        }
        let ok = true;
        for (const o of bed) {
          if ((x - o.x) ** 2 + (y - o.y) ** 2 < (0.978 * (o.r + r)) ** 2) {
            ok = false;
            break;
          }
        }
        if (!ok) {
          continue;
        }
        bed.push({
          x,
          y,
          r,
          u: speed + rand(-0.37, 0.03),
          v: rand(-0.11, 0.13),
          q: 0,
          s: 0,
          ax: 0,
          ay: 0,
          focus: rand(0.42, 0.84),
          lens: rand(0.88, 1.18),
        });
        break;
      }
    }
  }

  function entrain(model, dt) {
    const { list, bed, state, settings, drive, liquid } = model;
    const { width: W } = state;
    const { viscFactor, tensionFactor } = settings;
    const top = list[0];
    const low = list[1];
    if (!top || !low) {
      return;
    }
    const x = 0.5 * (top.x + low.x);
    const y = 0.5 * (top.y + low.y);
    const vx = 0.5 * (top.u + low.u);
    const vy = 0.5 * (top.v + low.v);
    // Match the bulk velocity beyond the outlet. Edge samples of the
    // grid can only provide traction while the cluster is in its domain.
    const influence = ramp(
      -0.5 * W - 0.43,
      -0.5 * W + 0.14,
      max(top.x1, low.x1),
    );
    for (const p of bed) {
      const u = liquid.at(p.x, p.y, 1, true);
      const drag = clamp((viscFactor * 0.27) / p.r, 3.2, 21);
      const du = (mix(vx, u[0], 0.2 * influence) - p.u) * drag;
      const dv = (mix(vy, u[1], 0.57 * influence) - p.v) * drag;
      p.u += dt * (du - 2.1 * (p.x - x) + 0.52 * drive.gradX);
      p.v += dt * (dv - 4.4 * (p.y - y) - 0.14);
      p.x += dt * p.u;
      p.y += dt * p.v;
      p.ax = 0.015 * (u[4] - u[7]);
      p.ay = 0.015 * (u[5] + u[6]);
    }
    resolvePairContacts(list, bed, dt, tensionFactor);
    separateCells(list, dt);
    for (const p of bed) {
      const a = clamp(dt * sqrt((0.0984 * tensionFactor) / p.r ** 3));
      p.q += a * (clamp(p.ax, -0.18, 0.18) - p.q);
      p.s += a * (clamp(p.ay, -0.18, 0.18) - p.s);
    }
  }

  // Only the first pass transfers momentum. The next five correct the
  // remaining overlaps, remeasuring each contour after its displacement.
  function resolvePairContacts(list, bed, dt, tensionFactor) {
    const [top, low] = list;
    for (let pass = 0; pass < 6; pass++) {
      for (const b of list) {
        b.tmpX.fill(0);
        b.tmpY.fill(0);
      }
      for (let i = 0; i < bed.length; i++) {
        const p = bed[i];
        for (let j = 0; j < i; j++) {
          const q = bed[j];
          const R = p.r + q.r;
          const dx = p.x - q.x;
          const dy = p.y - q.y;
          if (abs(dx) > R || abs(dy) > R) {
            continue;
          }
          const d = sqrt(dx * dx + dy * dy + 1e-12);
          const gap = R - d;
          if (gap <= 0) {
            continue;
          }
          const nx = dx / d;
          const ny = dy / d;
          const k = (q.r * q.r) / (q.r * q.r + p.r * p.r);
          const push = 0.76 * gap;
          p.x += nx * push * k;
          p.y += ny * push * k;
          q.x -= nx * push * (1 - k);
          q.y -= ny * push * (1 - k);
          if (pass) {
            continue;
          }
          const u = p.u - q.u;
          const v = p.v - q.v;
          const dv = clamp(
            32 * gap * tensionFactor - 0.54 * (u * nx + v * ny),
            0,
            1.47,
          );
          const fx = dv * nx - 0.15 * u;
          const fy = dv * ny - 0.15 * v;
          p.u += fx * k;
          p.v += fy * k;
          q.u -= fx * (1 - k);
          q.v -= fy * (1 - k);
          const a = 0.41 * dv * (nx * nx - ny * ny);
          const b = 0.82 * dv * nx * ny;
          p.ax -= a;
          p.ay -= b;
          q.ax -= a;
          q.ay -= b;
        }
        applyRimContact(p, top, dt, !pass, tensionFactor);
        applyRimContact(p, low, dt, !pass, tensionFactor);
      }
      for (const b of list) {
        for (let k = 0; k < b.n; k++) {
          const x = b.tmpX[k];
          const y = b.tmpY[k];
          b.X[k] += x;
          b.Y[k] += y;
          b.U[k] += (0.19 * x) / dt;
          b.V[k] += (0.19 * y) / dt;
        }
        measure(b);
      }
    }
  }

  function separateCells(list, dt) {
    const [top, low] = list;
    // Project the residual gas-gas overlap on the axis joining the
    // centroids. A rigid correction leaves area and local curvature intact.
    const dx = low.x - top.x;
    const dy = low.y - top.y;
    const dist = sqrt(dx * dx + dy * dy);
    const nx = dx / dist;
    const ny = dy / dist;
    let hi = -Infinity;
    let lo = Infinity;
    for (let i = 0; i < top.n; i++) {
      hi = max(hi, nx * top.X[i] + ny * top.Y[i]);
    }
    for (let i = 0; i < low.n; i++) {
      lo = min(lo, nx * low.X[i] + ny * low.Y[i]);
    }
    if (hi + 0.004 > lo) {
      const push = hi + 0.004 - lo;
      for (const b of list) {
        const q =
          (push * (b === top ? -low.area : top.area)) / (top.area + low.area);
        for (let i = 0; i < b.n; i++) {
          b.X[i] += q * nx;
          b.Y[i] += q * ny;
          b.U[i] += (0.33 * q * nx) / dt;
          b.V[i] += (0.33 * q * ny) / dt;
        }
        measure(b);
      }
    }
  }

  const COLUMN_POINTS = 84;
  const COLUMN_SPACING = 0.024;

  function createBranch(side) {
    const c = {
      side,
      r: new Float32Array(COLUMN_POINTS),
      dr: new Float32Array(COLUMN_POINTS),
      x: new Float32Array(COLUMN_POINTS),
      dx: new Float32Array(COLUMN_POINTS),
      edge: new Float32Array(COLUMN_POINTS),
    };
    c.r.fill(0.275);
    return c;
  }

  // The two gas columns transmit waves independently. Each element is
  // accelerated by pressure, meridional curvature and local liquid drag.
  // The narrowest ring sets only their shared boundary condition.
  function advanceColumn({ state, liquid, gas }, c, p, dt, T, mu, far, active) {
    const { width: W } = state;
    const { side, r, dr, x, dx, edge } = c;
    const g = p.link * (side > 0 ? 1 : 1 - ramp(0.087, 0.22, p.tip - p.y));
    const radius = min(0.46 * W, far);
    const impulse = clamp(p.v, -5, 5);
    const joint = g * p.neck;
    const origin =
      side > 0
        ? p.top
        : p.h - min(0.158, (1 - g) * (0.013 + 0.026 * max(0, -impulse)));
    c.origin = origin;
    const wave = (0.665 * T) / (COLUMN_SPACING * COLUMN_SPACING);
    r[0] = mix(r[1], p.neck, g);
    edge[0] = p.attached ? joint : 0;
    x[0] = p.x;
    for (let i = 1; i < COLUMN_POINTS; i++) {
      const j = min(i + 1, COLUMN_POINTS - 1);
      const d = i * COLUMN_SPACING;
      const y = origin + side * d;
      let l = liquid.at(x[i] - r[i], y)[0];
      let h = liquid.at(x[i] + r[i], y)[0];
      l /= 1 + abs(l);
      h /= 1 + abs(h);
      const slope = (r[j] - r[i - 1]) / (2 * COLUMN_SPACING);
      const curv = (r[j] + r[i - 1] - 2 * r[i]) / (1 + slope * slope);
      const shoulder = exp(-((d - 0.196) ** 2) / 0.047);
      const eps = exp(-d / 0.118);
      const head = (radius - 0.014 * max(0, d - 0.55)) * (1 - 0.52 * g * eps);
      const accel =
        (1.12 * side * impulse + 1.35 * gas) * shoulder +
        (side > 0 ? 1.65 : 3.25) * (h - l);
      dr[i] +=
        dt *
        (wave * curv +
          57 * (head - r[i]) +
          accel -
          8.45 * mu * dr[i] +
          (7.2 * active * p.flow - 1.94 * g) * shoulder);
      dx[i] +=
        dt *
        (wave * (x[j] + x[i - 1] - 2 * x[i]) -
          76 * x[i] -
          8 * mu * dx[i] +
          3.4 * (l + h) +
          (0.87 * impulse + 2 * active) * (l - h) * shoulder);
    }
    for (let i = 1; i < COLUMN_POINTS; i++) {
      r[i] = clamp(r[i] + dt * dr[i], 0.008, min(0.62, 0.49 * W));
      x[i] = clamp(x[i] + dt * dx[i], -0.19, 0.19);
    }
    // A free tip closes in local arc coordinates. The attached region
    // inherits the evolving bridge radius and a moving contact angle.
    const radius0 = clamp(0.43 * r[12] + 0.57 * r[20], 0.143, 0.51);
    const length = radius0 * (side > 0 ? 1.34 : 0.61);
    const spread = clamp(p.nv, -2, 2);
    const span =
      side > 0
        ? 0.525 + 0.026 * impulse - 0.061 * spread
        : 0.153 + 0.026 * impulse + 0.032 * spread + 0.103 * active;
    const pinch =
      side > 0 ? g : g * clamp(0.68 + 0.253 * spread - 0.11 * impulse, 0.13, 1);
    for (let i = 1; i < COLUMN_POINTS; i++) {
      const d = i * COLUMN_SPACING;
      const cap = radius0 * sqrt(max(0, 1 - max(0, 1 - d / length) ** 2));
      const base = mix(cap, r[i], ramp(0.33 * length, 1.25 * length, d));
      const z = clamp(d / max(0.112, span));
      const shoulder = 1 - (1 + 6.1 * z * z) * exp(-11.5 * z * z);
      const neck = mix(joint, r[i], shoulder);
      edge[i] = mix(base, neck, pinch);
    }
  }

  function meetColumn({ pool: p, state, settings }, b, dt) {
    const { height: H } = state;
    const { viscFactor } = settings;
    const overlap = b.y1 + 0.003 - p.top;
    if (overlap <= 0) {
      p.drain = max(0, p.drain - 2 * dt);
      return false;
    }
    // The opposing flow squeezes the liquid film between the bubble
    // and the new charge. Keep both surfaces separate until drainage.
    p.drain += (dt * (1 + 0.6 * max(0, b.v - p.w * H))) / sqrt(viscFactor);
    p.tip = (b.y1 + 0.003) / H + 0.5;
    p.top = b.y1 + 0.003;
    p.lower.origin = p.top;
    const impulse = clamp(5.6 * (b.v - p.w * H) + 84 * overlap, 0, 11);
    p.w += (dt * impulse) / H;
    for (let i = 0; i < b.n; i++) {
      b.G[i] -= impulse * ramp(b.y, b.y1, b.Y[i]);
    }
    if (p.drain < 0.14) {
      return false;
    }
    // Release the common film. The inlet takes up the detached
    // cell's height, radius and vertical momentum as a single cap.
    p.merged = true;
    p.tip = 0.5 + b.y0 / H;
    p.w = ((b.v + p.w * H) * 0.5) / H;
    p.top = p.lower.origin = b.y0;
    p.x = b.x;
    const radius = clamp(sqrt(b.area / Math.PI), 0.14, 0.45);
    for (let i = 0; i < COLUMN_POINTS; i++) {
      const f = 1 - ramp(0.07, 2 * radius, i * COLUMN_SPACING);
      p.lower.r[i] = mix(p.lower.r[i], radius, f);
      p.lower.x[i] = mix(p.lower.x[i], b.x, f);
    }
    return true;
  }

  const SHEET_POINTS = 94;

  // The column between the opposing inlets is open at both ends.
  // y is the displacement of the intervening sheet in frame heights.
  // The forcing specifies pressure valves. No frame positions are stored.
  function advanceReservoir(model, dt, u) {
    const { state, settings, rand, addPolygon, liquid, gas } = model;
    const { width: W, height: H } = state;
    const { tensionFactor, viscFactor, forceFactor } = settings;
    if (!model.pool) {
      model.pool = {
        y: -0.26,
        v: 0,
        tip: 1.45,
        w: 0,
        neck: 0.045,
        nv: 0,
        link: 0,
        charge: 0,
        flow: 0,
        open: false,
        feed: 0,
        dp: 0,
        dx: 0,
        x: 0,
        upper: createBranch(-1),
        lower: createBranch(1),
        ripple: new Float32Array(SHEET_POINTS),
        speed: new Float32Array(SHEET_POINTS),
      };
    }
    const p = model.pool;
    if (u < 2.83 && !p.born) {
      addPolygon(
        80,
        rand(-0.025, 0.03),
        0.71 * H,
        0.232,
        0.342,
        0,
        0.74,
        "detached",
      );
      p.born = true;
      p.drain = 0;
    }
    const gate = (a, b, r = 0.02) =>
      ramp(a - r, a + r, u) * (1 - ramp(b - r, b + r, u));
    const pulse = (a, w) => exp(-(((u - a) / w) ** 2));
    const mu = viscFactor ** 0.35;
    const gain = forceFactor ** 0.42;
    const T = sqrt(tensionFactor);
    const level = ramp(12.522, 12.558, u);
    const startup = gate(0.046, 0.435, 0.074);
    // Two short discharges and a longer one. The third opens the relief
    // valve, briefly releasing the pressure stored in the supply line.
    // Valve opening and closing have different time constants.
    const feed = (a, b, rin, rout) =>
      ramp(a - rin, a + rin, u) * (1 - ramp(b - rout, b + rout, u));
    const inlet =
      0.664 * startup +
      0.644 * feed(5.906, 6.272, 0.038, 0.102) +
      0.784 * feed(6.817, 7.229, 0.139, 0.125) +
      0.316 * gate(8.225, 8.433, 0.043) +
      0.779 * gate(8.433, 9.41, 0.043) +
      0.58 * feed(8.718, 9.096, 0.03, 0.259) +
      0.271 * gate(9.64, 12.54, 0.16) +
      level * (0.583 + 0.144 * ramp(14.22, 16.61, u)) +
      0.187 * feed(6.367, 6.59, 0.05, 0.144) +
      0.135 * feed(7.348, 7.547, 0.056, 0.106);
    const impact =
      744 * pulse(8.733, 0.015) -
      336 * pulse(9.423, 0.024) +
      305 * pulse(12.536, 0.016);
    const f = liquid.at(
      0,
      clamp((p.y - 0.5) * H, -0.48 * H, 0.48 * H),
      1,
      true,
    );
    const U = f[0] / (1 + 0.56 * abs(f[0]));
    const V = f[1] / (1 + 0.56 * abs(f[1]));
    // Inertance and finite compliance of the liquid slug, with viscous
    // losses in both feeds. Back pressure includes the flux in the neck.
    const k = u < 0.85 ? 168 : 365;
    const damping = 1.68 * sqrt(k) * mu;
    const force =
      k * (gain * inlet - 0.256 - p.y) +
      gain * impact -
      damping * p.v +
      1.62 * gas +
      1.72 * V -
      1.45 * p.nv * p.neck;
    p.v = clamp(p.v + force * dt, -15, 15);
    p.y += p.v * dt;
    p.h = (p.y - 0.5) * H;
    // An initially free cap advances from below. Its inertia competes
    // with the descending sheet and the pressure from the lower inlet.
    const press = gate(1.69, 19.52, 0.19);
    const back =
      gate(5.84, 6.255) + gate(6.756, 7.266) + gate(8.22, 9.48) + level;
    const release =
      gate(6.235, 6.402) +
      gate(7.241, 7.364) +
      gate(9.405, 9.55) +
      gate(10.34, 12.52, 0.16) +
      ramp(17.25, 17.61, u);
    const head =
      1.4 -
      1.414 * press +
      0.806 * gate(1.69, 2.65, 0.18) +
      0.128 * gate(4.167, 5.06, 0.138) +
      0.163 * pulse(5.016, 0.041) +
      0.135 * gate(5.18, 5.88, 0.085) -
      0.236 * gate(7.58, 8.31, 0.133) -
      0.12 * back +
      0.22 * release -
      0.34 * pulse(5.09, 0.033) -
      0.251 * pulse(5.279, 0.041) -
      0.233 * pulse(5.553, 0.043) +
      0.126 * pulse(5.79, 0.04);
    if (u > 2.95) {
      p.merged = false;
    }
    const free = max(
      p.merged ? min(head, 0.036) : head,
      p.y + 0.201 * release - 0.12 * (1 - release),
    );
    const rebound = clamp(-p.v * 0.56, 0, 1) * ramp(0.29, 0.03, p.neck);
    const kp = 201 + 112 * back;
    p.w +=
      dt *
      (kp * (free - p.tip) - 1.31 * sqrt(kp) * mu * p.w + 6 * gas + 3.1 * V);
    p.tip += dt * p.w;
    const squeeze = max(0, p.v - p.w);
    const contact = p.tip <= p.y + 0.01;
    if (p.tip <= p.y) {
      p.tip = p.y;
      p.w = mix(p.w, p.v, 0.88);
    }
    // A pressure-operated valve charges slowly and drains quickly.
    // Flow-induced thinning can pinch the bridge before the next surge.
    const active = level * (1 - ramp(15.11, 16.75, u));
    p.charge +=
      dt * (p.open ? -16.6 * p.charge : active * gain * 3.95 - 1.35 * p.charge);
    if (p.charge > 0.81) {
      p.open = true;
    }
    if (p.charge < 0.206) {
      p.open = false;
    }
    p.flow += dt * 33 * ((p.open ? 1 : 0) - p.flow);
    const load = clamp(
      (contact ? 1 : 0) + ramp(0.115, 0.0, p.tip - p.y) * 0.42,
    );
    p.link += dt * (load - p.link) * (load > p.link ? 66 : 44);
    const close = 1 - ramp(16.74, 17.54, u);
    const supply =
      load *
      close *
      (0.081 +
        0.054 * level +
        0.033 * clamp(squeeze) +
        0.274 * (p.flow - 0.307 * active) -
        0.029 * rebound);
    const capillary = (0.142 * T) / max(0.012, p.neck);
    p.nv +=
      dt *
      (741 * (supply - p.neck) -
        capillary -
        20.8 * mu * p.nv +
        8 * gas +
        2 * V -
        1.7 * p.v);
    p.neck += p.nv * dt;
    if (p.neck < 0.004) {
      p.neck = 0.004;
      p.nv = max(0, p.nv);
    }
    if (p.neck > 0.324) {
      p.neck = 0.324;
      p.nv = min(0, p.nv);
    }
    // When the neck has thinned out, the two caps close independently.
    p.top = (p.tip - 0.5) * H;
    if (p.tip - p.y < 0.007) {
      p.top = p.h;
    }
    p.attached = abs(p.top - p.h) < 1e-6;
    p.dx +=
      dt *
      (3.7 * U -
        121 * p.x -
        9 * p.dx +
        1.17 * gas +
        clamp(p.v, -6, 6) * (1.17 * gas + 0.82 * U) +
        clamp(p.nv, -3, 3) * (0.81 + U + 0.8 * gas));
    p.x += dt * p.dx;
    p.dp += dt * (136 * (inlet - p.feed) - 18 * p.dp);
    p.feed += dt * p.dp;
    const swelling = clamp(
      0.094 * p.feed + 0.042 * max(0, p.flow - 0.4) + 0.008 * abs(p.v),
      0,
      0.145,
    );
    advanceColumn(
      model,
      p.lower,
      p,
      dt,
      T,
      mu,
      0.252 + 0.066 * ramp(5.15, 6.13, u) + swelling + 0.127 * active,
      active,
    );
    advanceColumn(
      model,
      p.upper,
      p,
      dt,
      T,
      mu,
      0.206 + 0.1 * ramp(3.7, 6, u) + 0.63 * swelling + 0.058 * level,
      active,
    );
    // Shallow waves on the sheet. Leave the mean height to the slug.
    const d = W / (SHEET_POINTS - 1);
    let m = 0;
    for (let i = 0; i < SHEET_POINTS; i++) {
      const x = i * d - 0.5 * W;
      const a = p.ripple[max(0, i - 1)];
      const b = p.ripple[i];
      const c = p.ripple[min(i + 1, SHEET_POINTS - 1)];
      const v = liquid.at(x, p.h, 1, true);
      const local = 0.28 * clamp(v[1] - V, -1, 1) + 0.016 * clamp(v[7], -7, 7);
      p.speed[i] +=
        dt *
        ((0.35 * T * (a + c - 2 * b)) / (d * d) -
          68 * b -
          6.1 * mu * p.speed[i] +
          local +
          0.002 * clamp(force, -175, 175) * exp(-((x - p.x) ** 2) / 0.026) +
          rand(-0.58, 0.58));
      m += p.speed[i];
    }
    for (let i = 0; i < SHEET_POINTS; i++) {
      p.speed[i] -= m / SHEET_POINTS;
      p.ripple[i] += dt * p.speed[i];
    }
  }

  // ── 投影と描画 ──

  /* Monochrome transmission. Each moving interface contributes a soft optical
   depth around its rim. The final tone curve exposes the whole sheet at once.
   Only a projected bubble's bounding box is sampled. */
  function createSurface(ctx) {
    const surface = { width: 0, height: 0, scale: 1, grain, resize, expose };
    const curve = new Uint16Array(768);

    function resize(width, height) {
      if (surface.width === width && surface.height === height) {
        return;
      }
      surface.width = width;
      surface.height = height;
      surface.scale = Math.min(height, width * 1.16);
      surface.ink = new Uint16Array(width * height);
      surface.frame = ctx.createImageData(width, height);
      surface.pixels = new Uint32Array(surface.frame.data.buffer);
    }

    // Tabulate the radial falloff once per bubble so the inner raster loop
    // only needs to compute a deformed radius and read a sample.
    function buildProfile(
      radius,
      spreadRadius,
      lens,
      phase,
      wet,
      focus,
      alpha,
    ) {
      const thick = wet
        ? (0.013 + 0.185 * radius) * lens
        : (0.024 + 0.004 * sin(phase * 0.33)) * lens;
      const core = wet
        ? 0.62 * (1 - ramp(0.012, 0.103, radius / lens))
        : 0.82 - 0.81 * ramp(0.007, 0.074, radius / lens);
      const innerRadius = clamp(0.938 - thick / radius, 0.12, 0.91);
      const gradient = wet
        ? 0.21 + 0.004 / radius
        : 0.19 + 0.095 * focus + 0.006 / radius;
      const opacity =
        alpha *
        (wet
          ? 0.715 + 0.275 * ramp(0.015, 0.087, radius) - 0.2 * focus
          : clamp(
              0.963 - 0.224 * focus - 0.312 * (1 - ramp(0.001, 0.047, radius)),
              0.31,
              1,
            ));
      const strength = 276 * opacity;
      const tableScale = 750 / (1 + spreadRadius) ** 2;
      for (let i = 0; i < 752; i++) {
        const d = sqrt(i / tableScale);
        const v =
          ramp(1 + spreadRadius, 1 - spreadRadius, d) *
          (core +
            (1 - core) *
              ramp(innerRadius - gradient, innerRadius + gradient, d));
        curve[i] = Math.round(strength * v);
      }
      return tableScale;
    }

    function expose({
      x,
      y,
      rx,
      ry,
      angle,
      phase,
      roughness,
      focus,
      alpha,
      lens,
      wet = false,
    }) {
      if (alpha < 0.003) {
        return;
      }
      const { width, height, ink, scale: S } = surface;
      const centerX = x * S + width * 0.5;
      const centerY = y * S + height * 0.5;
      const major = rx * S;
      const minor = ry * S;
      const radius = sqrt(major * minor) / S;
      const cosine = cos(angle);
      const sine = sin(angle);
      // A wet cluster scatters light through the neighboring films.
      const spread = wet
        ? 0.143 + 0.0087 / radius
        : clamp(
            0.095 + (0.0032 / lens + 0.0043 * focus) / min(rx, ry),
            0.1,
            0.76,
          );
      const spreadRadius = max(spread, 0.64 / min(major, minor));
      const extent = 1.28 + spreadRadius;
      const xrad =
        sqrt((major * cosine) ** 2 + (minor * sine) ** 2) * extent + 1;
      const yrad =
        sqrt((major * sine) ** 2 + (minor * cosine) ** 2) * extent + 1;
      const x0 = max(0, Math.floor(centerX - xrad));
      const x1 = min(width, Math.ceil(centerX + xrad));
      const y0 = max(0, Math.floor(centerY - yrad));
      const y1 = min(height, Math.ceil(centerY + yrad));
      if (y1 <= y0 || x1 <= x0) {
        return;
      }
      const tableScale = buildProfile(
        radius,
        spreadRadius,
        lens,
        phase,
        wet,
        focus,
        alpha,
      );
      const lobe = roughness * (0.065 + 0.055 * sin(phase * 1.27));
      const lobeX = cos(phase * 0.76) * lobe;
      const lobeY = sin(phase * 0.76) * lobe;
      const edge = roughness * 0.044 * sin(2 * phase);
      const slim = ramp(1.87, 7.5, rx / ry);
      const skew =
        roughness * 0.044 * cos(phase * 1.1) + slim * 0.22 * sin(phase * 0.49);
      const bow = slim * 0.33 * sin(phase * 1.07);
      const du = cosine / major;
      const dv = -sine / minor;
      const tu = sine / major;
      const tv = cosine / minor;
      for (let py = y0; py < y1; py++) {
        let u = du * (x0 - centerX) + tu * (py - centerY);
        let v = dv * (x0 - centerX) + tv * (py - centerY);
        let index = py * width + x0;
        for (let px = x0; px < x1; px++, index++, u += du, v += dv) {
          const uu = u * u;
          if (uu > extent * extent) {
            continue;
          }
          const k = v - bow * (uu - 0.33);
          const vv = k * k;
          const z = uu + vv;
          if (z > extent * extent) {
            continue;
          }
          // Third and fourth capillary modes, pinched ends in high shear.
          const dist =
            z +
            (lobeX * u * (uu - 3 * vv) +
              lobeY * k * (3 * uu - vv) +
              edge * (z * z - 8 * uu * vv) +
              skew * u * vv * 1.65) *
              min(1, 1.04 / z) +
            slim * 0.88 * uu * vv;
          const sample = (dist * tableScale) | 0;
          if (sample < 751 && sample >= 0) {
            const value = curve[sample];
            const old = ink[index];
            ink[index] = old + value * (1 - min(1, old * 0.0034));
          }
        }
      }
    }
    return surface;
  }

  // The same repeating grain is used by the film and the live generator.
  const grain = new Int8Array(65536);
  for (let n = 0, s = 34211; n < grain.length; n++) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    grain[n] = ((s & 255) + ((s >> 8) & 255) + ((s >> 16) & 255) - 383) >> 3;
  }

  // Pressure differences bend the three films. Near the meeting point,
  // a rounded intersection of the cell interiors leaves a liquid channel.
  function drawJunction({ width, height, scale, ink }, cell, t) {
    const angle = cell.rot;
    const pro = cos(angle);
    const ort = sin(angle);
    const peak = 255 * cell.a;
    let i = 0;
    const inv = 1 / scale;
    const wav = 0.055 * sin(t * 4.5);
    const dx = 0.058 * sin(1.5 * t);
    const dy = 0.041 * cos(2.8 * t);
    const dc = -dx - dy;
    for (let y = 0; y < height; y++) {
      const v = (y - height * 0.5) * inv - cell.y;
      const row =
        0.009 * sin(t * 2.35 + v * 11) + 0.002 * sin(v * 18 - 6.4 * t);
      for (let x = 0; x < width; x++, i++) {
        const u = (x - width * 0.5) * inv - cell.x;
        const a = pro * u + ort * v;
        const b = pro * v - ort * u;
        const k = a * a + b * b;
        const A = -a + dx * k;
        const B = 0.5 * a + 0.8660254 * b + dy * k;
        const C = 0.5 * a - 0.8660254 * b + dc * k;
        const hi = max(A, B, C);
        const lo = min(A, B, C);
        let d = (2 * hi + lo - A - B - C) * 0.57735027;
        if (d > 0.103) {
          continue;
        }
        const sep = (A + B + C - hi - 2 * lo) * 0.57735027;
        const q = max(0, 1 - sep / 0.175);
        d -= 0.044 * q * q;
        d += row * (0.16 + min(1, k)) + wav * k * 0.1;
        const w = 0.018 + 0.007 * sin(5 * a + t * 1.68) * sin(4 * b - t);
        const ad = abs(d);
        const intensity =
          ramp(w + 0.009, w - 0.01, ad) *
          (0.66 + 0.34 * ramp(0.001, w * 0.59, ad));
        ink[i] += peak * intensity;
      }
    }
  }

  function drawBubbles({ expose }, drops, { height: H, spray }) {
    for (const b of drops) {
      const x = b.x / b.z;
      const y = b.y / b.z;
      const r = b.r / b.z;
      const strain = min(1.53, sqrt(b.qx * b.qx + b.qy * b.qy));
      // A finite scan time shears the projected conic; transform its
      // covariance before extracting the new principal axes.
      const L = exp(2 * strain);
      const ca = cos(b.angle);
      const sa = sin(b.angle);
      const xx = L * ca * ca + (sa * sa) / L;
      const yy = L * sa * sa + (ca * ca) / L;
      const xy = (L - 1 / L) * ca * sa;
      const U = (b.u - b.w * x) / b.z;
      const V = (b.v - b.w * y) / b.z;
      const read = 0.037 / H;
      const fy = 1 / clamp(1 - read * V, 0.44, 1.85);
      const fx = clamp(read * U * fy, -1.37, 1.37);
      const a = xx + fx * (2 * xy + fx * yy);
      const d = yy * fy * fy;
      const e = (xy + fx * yy) * fy;
      const long = sqrt(0.5 * (a + d + sqrt((a - d) ** 2 + 4 * e * e)));
      let angle = 0.5 * Math.atan2(2 * e, a - d);
      angle += Math.PI * Math.round((b.angle - angle) / Math.PI);
      const short = fy / long;
      const focus =
        min(1.65, abs(b.z - 1.07) * 0.93 + 0.01 * sqrt(U * U + V * V)) * b.cam;
      const alpha =
        ramp(0, b.entry, b.age) *
        ramp(b.life, b.life - min(0.093, b.life * 0.28), b.age) *
        ramp(0.32, 0.44, b.z);
      expose({
        x,
        y,
        rx: r * long,
        ry: r * short,
        angle,
        phase: b.phi,
        roughness:
          b.rough *
          (0.58 +
            strain * 0.32 +
            2.7 * b.crush +
            0.087 * spray +
            0.12 * ramp(0.04, 0.14, r)),
        focus,
        alpha,
        lens: b.lens,
      });
    }
  }

  // Rasterise each segment along its dominant axis, with end caps and a
  // diffuse penumbra. Width depends on current stretch, not on screen row.
  function strip({ width, height, ink }, x, y, X, Y, r, a) {
    const dx = X - x;
    const dy = Y - y;
    const vertical = abs(dy) > abs(dx);
    const t = vertical ? y : x;
    const o = vertical ? x : y;
    const d = vertical ? dy : dx;
    const w = vertical ? dx : dy;
    const length = sqrt(d * d + w * w + 0.001);
    const inverseSquared = 1 / (length * length);
    const A = vertical ? height : width;
    const B = vertical ? width : height;
    const lo = max(0, Math.floor(min(t, t + d) - r));
    const hi = min(A, Math.ceil(max(t, t + d) + r));
    const pad = r * 1.53 + 0.8;
    for (let u = lo; u < hi; u++) {
      const v = o + w * clamp((u - t) / (d || 1));
      const start = max(0, Math.floor(v - pad));
      const end = min(B, Math.ceil(v + pad));
      for (let k = start; k < end; k++) {
        const along = clamp(((u - t) * d + (k - o) * w) * inverseSquared);
        const p = u - t - d * along;
        const q = k - o - w * along;
        const z = (p * p + q * q) / (r * r);
        if (z >= 1) {
          continue;
        }
        const at = vertical ? u * width + k : k * width + u;
        ink[at] = max(ink[at], a * (1 - z) * (1 - z));
      }
    }
  }

  function drawSheets(surface, fronts) {
    const { width, height, scale } = surface;
    for (const sheet of fronts) {
      const { x, y, n, th, neck, tx, ty } = sheet;
      const alpha =
        ramp(0, 0.033, sheet.age) *
        ramp(sheet.life, sheet.life - 0.086, sheet.age);
      for (let i = 0; i < n; i++) {
        const opacity =
          alpha * ramp(0.106, 0.039, neck[i]) * ramp(0, 5, min(i, n - 1 - i));
        if (opacity < 0.001) {
          continue;
        }
        const x0 = width * 0.5 + scale * x[i];
        const x1 = width * 0.5 + scale * x[i + 1];
        const y0 = height * 0.5 + scale * y[i];
        const y1 = height * 0.5 + scale * y[i + 1];
        const r = max(1.28, scale * th[i] * 2.14);
        strip(surface, x0, y0, x1, y1, r, 296 * opacity);
        if (th[i] > 0.012) {
          const d = r * 0.77;
          strip(
            surface,
            x0 + d * ty[i],
            y0 - d * tx[i],
            x1 + d * ty[i],
            y1 - d * tx[i],
            r * 0.66,
            96 * opacity,
          );
        }
      }
    }
  }

  // Composite line segments by maximum optical density so overlapping
  // segments do not darken the joints between consecutive vertices.
  function edge({ width, height, ink }, x, y, xx, yy, r, amp, soft) {
    const x0 = max(0, Math.floor(min(x, xx) - r));
    const x1 = min(width, Math.ceil(max(x, xx) + r));
    const y0 = max(0, Math.floor(min(y, yy) - r));
    const y1 = min(height, Math.ceil(max(y, yy) + r));
    if (x1 <= x0 || y1 <= y0) {
      return;
    }
    const dx = xx - x;
    const dy = yy - y;
    const inverseLengthSquared = 1 / (dx * dx + dy * dy + 1e-6);
    const inverseRadiusSquared = 1 / (r * r);
    for (let i = y0; i < y1; i++) {
      const offsetY = i - y;
      const start = i * width;
      for (let j = x0; j < x1; j++) {
        const offsetX = j - x;
        const fraction = min(
          1,
          max(0, (offsetX * dx + offsetY * dy) * inverseLengthSquared),
        );
        const distanceX = offsetX - fraction * dx;
        const distanceY = offsetY - fraction * dy;
        const distanceSquared =
          (distanceX * distanceX + distanceY * distanceY) *
          inverseRadiusSquared;
        if (distanceSquared >= 1) {
          continue;
        }
        const value = soft
          ? amp * (1 - distanceSquared) * (1 - distanceSquared)
          : amp * min(1, (1 - distanceSquared) * 1.48);
        if (ink[start + j] < value) {
          ink[start + j] = value;
        }
      }
    }
  }

  function drawBed(bed, surface) {
    for (const p of bed) {
      const k = exp(sqrt(p.q * p.q + p.s * p.s));
      surface.expose({
        x: p.x,
        y: p.y,
        rx: (p.r + 0.009) * k,
        ry: (p.r + 0.009) / k,
        angle: 0.5 * Math.atan2(p.s, p.q),
        phase: p.s,
        roughness: 0.53,
        focus: p.focus,
        alpha: 0.815,
        lens: p.lens,
        wet: true,
      });
    }
  }

  const defaultRim = { thickness: 0.0091, opacity: 232, soft: false };
  const rimProfiles = {
    ring: { ...defaultRim, thickness: 0.0077 },
    wall: { thickness: 0.036, opacity: 266, soft: true },
    pair: { thickness: 0.035, opacity: 230, soft: true },
  };

  function drawMembranes({ power, kind, list, bed, pool, state }, surface) {
    const { width, height, scale: S } = surface;
    if (power <= 0.002) {
      return;
    }
    if (kind === "pool") {
      drawThroat(pool, power, state.time, surface);
    }
    if (kind === "pair") {
      drawBed(bed, surface);
    }
    for (const b of list) {
      const { thickness, opacity, soft } = rimProfiles[b.style] ?? defaultRim;
      const pad = thickness * S;
      for (let j = 0; j < b.n; j++) {
        const next = (j + 1) % b.n;
        edge(
          surface,
          width * 0.5 + S * b.X[j],
          height * 0.5 + S * b.Y[j],
          width * 0.5 + S * b.X[next],
          height * 0.5 + S * b.Y[next],
          max(1.07, pad * b.film[j]),
          power * opacity,
          soft,
        );
      }
      for (const p of b.beads) {
        const pos = ((p.pos + 100) % 1) * b.n;
        const i = Math.floor(pos);
        const d = pos - i;
        const x = b.X[i] + d * b.A[i] * b.L[i] + (p.r + 0.009) * b.B[i];
        const y = b.Y[i] + d * b.B[i] * b.L[i] - (p.r + 0.009) * b.A[i];
        surface.expose({
          x,
          y,
          rx: p.r,
          ry: p.r * (1 + 0.067 * p.v),
          angle: Math.atan2(b.B[i], b.A[i]),
          phase: p.f * 0.41,
          roughness: 0.7,
          focus: 0.69,
          alpha: power,
          lens: p.lens,
        });
      }
    }
  }

  function subdivisions(index) {
    if (index === 0) {
      return 9;
    }
    return index < 9 ? 3 : 1;
  }

  function drawThroat(p, power, time, surface) {
    const { width, height, scale: S, grain } = surface;
    const c = p.lower;
    // Interpolate in arc length near the cap. A vertical step
    // spans many pixels on the nearly horizontal part of a free rim.
    const path = (i, j) => width * 0.5 + S * (c.x[i] + j * c.edge[i]);
    for (let sign = -1; sign <= 1; sign += 2) {
      let px = path(0, sign);
      let py = height * 0.5 + c.origin * S;
      for (let i = 0; i < COLUMN_POINTS - 1; i++) {
        const y = 0.5 * height + (c.origin + COLUMN_SPACING * i) * S;
        if (y > height + 4) {
          break;
        }
        const n = subdivisions(i);
        for (let k = 1; k <= n; k++) {
          const u = k / n;
          const cap = i === 0 && !p.attached;
          const a = cap ? u * u : u;
          const center = mix(c.x[i], c.x[i + 1], a);
          const b = cap ? sqrt(a) : a;
          const rad = mix(c.edge[i], c.edge[i + 1], b);
          const x1 = width * 0.5 + S * (center + sign * rad);
          const y1 = y + COLUMN_SPACING * S * a;
          edge(surface, px, py, x1, y1, max(1, S * 0.0052), power * 210, false);
          px = x1;
          py = y1;
        }
      }
    }
    let last = 0;
    for (let i = 0; i < SHEET_POINTS; i++) {
      const x = (width * i) / (SHEET_POINTS - 1);
      const y =
        (p.y + 0.207 + 0.0056 * clamp(p.v, -4, 3)) * height +
        S *
          (0.92 * p.ripple[i] +
            (0.001 * grain[(i + Math.floor(time * 25) * 157) & 65535]) / 23);
      if (i) {
        edge(
          surface,
          x - width / (SHEET_POINTS - 1),
          last,
          x,
          y,
          max(1, S * 0.0044),
          power * 204,
          false,
        );
      }
      last = y;
    }
  }

  // The upper reservoir is a transmission mask over the developed frame.
  // Keep the crest scratch space local to each playback context.
  function postReservoir(
    { kind, power, pool, state },
    surface,
    negative,
    crest,
  ) {
    if (kind !== "pool" || power <= 0.002) {
      return;
    }
    const { width, height, scale: S, grain, pixels } = surface;
    const p = pool;
    const c = p.upper;
    const Y0 = p.y * height;
    if (Y0 < -0.055 * S) {
      return;
    }
    let maxY = 0;
    const grainStart = (Math.floor(state.time * 25) * 607) & 65535;
    const profile = width > crest.length ? new Float32Array(width) : crest;
    for (let i = 0; i < width; i++) {
      const a = (i * (SHEET_POINTS - 1)) / width;
      const j = a | 0;
      const tex =
        grain[(grainStart + (i >> 2)) & 65535] * 0.000045 +
        grain[(i + grainStart) & 65535] * 0.000019;
      profile[i] = Y0 + S * (mix(p.ripple[j], p.ripple[j + 1], a - j) + tex);
      maxY = max(maxY, profile[i]);
    }
    const rows = min(height, Math.ceil(maxY + 0.006 * S));
    for (let y = 0; y < rows; y++) {
      const d = c.origin - (y - 0.5 * height) / S;
      const a = clamp(d / COLUMN_SPACING, 0, COLUMN_POINTS - 1.001);
      const j = a | 0;
      const w = mix(
        c.edge[j],
        c.edge[j + 1],
        j === 0 && !p.attached ? sqrt(a) : a - j,
      );
      const center = 0.5 * width + S * mix(c.x[j], c.x[j + 1], a - j);
      const rim = ramp(-0.006, 0.009, d);
      const tone = 37 + 5.8 * clamp(p.feed) + 2.2 * p.flow;
      for (let x = 0, k = y * width; x < width; x++, k++) {
        const boundary = ramp(-0.003, 0.003, (profile[x] - y) / S);
        if (boundary <= 0) {
          continue;
        }
        const dist = w - abs(x - center) / S;
        const dark = rim * ramp(-0.006, 0.029, dist);
        const bright = rim * ramp(0.017, 0.001, abs(dist));
        const gray =
          218 -
          (tone +
            8 * clamp(dist / 0.22) +
            4.8 * clamp(d) -
            3.8 * clamp(d / 0.24)) *
            dark +
          11 * bright +
          grain[(k + grainStart) & 65535] * 0.084;
        const amount = power * boundary;
        const color = clamp(
          ((pixels[k] & 255) * (1 - amount) +
            (negative ? gray : 223 - gray) * amount) |
            0,
          3,
          235,
        );
        pixels[k] =
          0xff000000 |
          (max(0, color - 5) << 16) |
          (max(0, color - 1) << 8) |
          color;
      }
    }
  }

  // Map accumulated optical depth to luminance, then sample the scan lines
  // with a small horizontal jitter and the same grain at each 25 Hz exposure.
  const positiveCurve = new Int32Array(1024);
  const negativeCurve = new Int32Array(1024);
  for (let i = 0; i < 1024; i++) {
    const a = clamp(i / 260);
    positiveCurve[i] = Math.round(
      210 * (0.23 * a + 0.77 * ramp(0.01, 0.994, a)),
    );
    negativeCurve[i] = Math.round(
      213 * (0.068 * a + 0.932 * ramp(0.14, 0.74, a)),
    );
  }

  function develop(
    { width, height, scale: scale, ink, pixels, grain },
    t,
    negative,
  ) {
    const table = negative ? negativeCurve : positiveCurve;
    const field = (Math.floor(t * 25) * 6907) & 65535;
    for (let y = 0, index = 0; y < height; y++) {
      const rand = grain[(field + y * 151) & 65535];
      const flick = grain[(field + (y >> 2) * 7) & 65535];
      const offset = Math.round(
        ((0.025 * rand +
          0.019 * flick +
          0.36 * sin((y * 18.1) / height + 4 * t)) *
          scale) /
          1010,
      );
      let n = index + offset;
      const base = negative
        ? 3
        : 224 +
          Math.round(
            0.009 * rand +
              0.45 * sin((4.2 * y) / height - 0.65 * t) +
              0.68 * cos(y * 0.017 + 0.22 * t),
          );
      for (let x = 0; x < width; x++, index++, n++) {
        const i = x + offset < 0 || x + offset >= width ? 0 : ink[n];
        const jitter = grain[(index + field) & 65535];
        if (i < 3) {
          const m = base + (jitter >> 5);
          pixels[index] = negative
            ? 0xff000000 | (m * 65793)
            : 0xff000000 | ((m - 6) << 16) | ((m - 1) << 8) | m;
          continue;
        }
        const density =
          table[
            min(
              1023,
              ((i * 4 + (ink[n - 1] || 0) + (ink[n + 1] || 0) + 3) / 6) | 0,
            )
          ];
        const grainWeight = (9 + 0.13 * min(240, i)) * 0.011;
        const edgeDifference = (ink[n - 2] | 0) - (ink[n + 2] | 0);
        const fringe = edgeDifference >> 4;
        let color =
          base +
          (negative ? density : -density) +
          ((jitter * grainWeight * 0.84 + rand * 0.038) | 0);
        color = max(8, min(242, color));
        const r = color + fringe;
        const g = color - 1;
        const b = color - (negative ? 1 : 5) - fringe;
        pixels[index] =
          0xff000000 | (clamp(b, 0, 255) << 16) | (g << 8) | clamp(r, 0, 255);
      }
    }
  }

  // ── 全編のシーンと駆動信号 ──

  // The movement changes are the large-scale editing cues of the 25 fps reference.
  // Sprays, sheets and slow cells have their own clocks within each passage.
  const totalTime = 591.6;
  const cues = [
    [0, "black"],
    [4.45, "jet"],
    [6.3, "beads"],
    [8.2, "needle"],
    [10.4, "drift"],
    [14.8, "hush"],
    [19.32, "beads"],
    [21.3, "needle"],
    [24.68, "jet"],
    [26.92, "column"],
    [30.12, "cloud"],
    [32.4, "mix"],
    [34.24, "beads"],
    [35.76, "column"],
    [41.38, "tide"],
    [49.92, "cloud"],
    [51.28, "beads"],
    [53.83, "wall"],
    [55.22, "rain"],
    [56.88, "wall"],
    [58.78, "fork"],
    [60.4, "hush"],
    [61.44, "fork"],
    [62.18, "ring"],
    [63.44, "column"],
    [72.96, "fold"],
    [75.05, "wall"],
    [76.18, "fork"],
    [78.14, "ring"],
    [79.42, "column"],
    [81.2, "wall"],
    [82.04, "tide"],
    [84.86, "wall"],
    [85.66, "column"],
    [87, "wall"],
    [88.46, "column"],
    [97.52, "drift"],
    [98.74, "turn"],
    [99.5, "pair"],
    [100.16, "wall"],
    [101.52, "hush"],
    [104.32, "beads"],
    [107, "jet"],
    [110.4, "spout"],
    [113.7, "needle"],
    [116.7, "beads"],
    [119.76, "spout"],
    [121.55, "mix"],
    [124.8, "jet"],
    [126.92, "slant"],
    [128.2, "needle"],
    [129, "mix"],
    [131.9, "fork"],
    [133.64, "column"],
    [137.04, "cloud"],
    [139.06, "slant"],
    [139.92, "cloud"],
    [141.8, "mix"],
    [143.7, "fork"],
    [144.42, "column"],
    [148.2, "wall"],
    [149.72, "column"],
    [151.72, "cloud"],
    [153, "slant"],
    [155.94, "fold"],
    [157.22, "jet"],
    [157.87, "slant"],
    [159.97, "mix"],
    [161.59, "drift"],
    [162.93, "fold"],
    [163.84, "slant"],
    [165.52, "mix"],
    [166.88, "fold"],
    [168.1, "jet"],
    [170.28, "beads"],
    [172.2, "needle"],
    [175.88, "drift"],
    [178.75, "hush"],
    [181.8, "spout"],
    [184.08, "needle"],
    [186.23, "hush"],
    [187.4, "spout"],
    [189.64, "needle"],
    [191.79, "slant"],
    [193.98, "mix"],
    [194.9, "fold"],
    [196.5, "spout"],
    [199.12, "hush"],
    [199.88, "rain"],
    [200.48, "wall"],
    [201.9, "fork"],
    [203.04, "wall"],
    [204.1, "ring"],
    [205.13, "fork"],
    [207.04, "wall"],
    [208.3, "ring"],
    [210.24, "hush"],
    [211.1, "wall"],
    [212.45, "slant"],
    [214.36, "mix"],
    [215.9, "drift"],
    [216.32, "turn"],
    [217.11, "wall"],
    [218.88, "fork"],
    [220.65, "hush"],
    [221.68, "column"],
    [223.44, "wall"],
    [225.15, "ring"],
    [226.52, "mix"],
    [228, "beads"],
    [231.68, "wall"],
    [234.69, "hush"],
    [236.03, "wall"],
    [238.07, "hush"],
    [239.08, "wall"],
    [240.34, "cloud"],
    [241.31, "hush"],
    [243.04, "jet"],
    [245.48, "hush"],
    [247.92, "beads"],
    [250.54, "jet"],
    [253.51, "drift"],
    [255.4, "needle"],
    [258.94, "beads"],
    [262.8, "hush"],
    [266.63, "drift"],
    [268.72, "fold"],
    [270.45, "wall"],
    [271.5, "slant"],
    [272.62, "fold"],
    [274.95, "wall"],
    [277.26, "column"],
    [282.04, "ring"],
    [285.12, "column"],
    [289.04, "fold"],
    [289.44, "slant"],
    [290.13, "hush"],
    [290.52, "fold"],
    [291.58, "slant"],
    [291.92, "fold"],
    [292.55, "slant"],
    [293.01, "fold"],
    [293.77, "mix"],
    [294.3, "slant"],
    [294.9, "fold"],
    [295.54, "slant"],
    [296.99, "mix"],
    [299.22, "jet"],
    [302.3, "drift"],
    [303.96, "hush"],
    [305.96, "pool"],
    [325.04, "hush"],
    [326.27, "fork"],
    [328.01, "ring"],
    [329.04, "fork"],
    [330.28, "column"],
    [332.35, "ring"],
    [340.02, "column"],
    [344.03, "wall"],
    [345.56, "fork"],
    [348.3, "ring"],
    [350.4, "mix"],
    [351.29, "wall"],
    [352.53, "fork"],
    [354.19, "ring"],
    [356.39, "wall"],
    [357.19, "hush"],
    [358.54, "mix"],
    [360.94, "needle"],
    [363.79, "beads"],
    [365.51, "jet"],
    [367.87, "drift"],
    [370.25, "hush"],
    [379.01, "mist"],
    [382.7, "drift"],
    [387.56, "beads"],
    [390.55, "spout"],
    [392.1, "slant"],
    [393.52, "foam"],
    [395.64, "cloud"],
    [397.66, "beads"],
    [402.55, "jet"],
    [405.22, "wall"],
    [407.42, "ring"],
    [408.68, "tide"],
    [410.48, "cloud"],
    [412.6, "spout"],
    [414.34, "needle"],
    [416.15, "beads"],
    [419.08, "hush"],
    [421.56, "slant"],
    [422.37, "jet"],
    [424.18, "needle"],
    [425.2, "wall"],
    [426.12, "cloud"],
    [428.26, "fork"],
    [429.1, "column"],
    [434.19, "fold"],
    [436.22, "slant"],
    [438.12, "wall"],
    [439.68, "fold"],
    [440.99, "jet"],
    [441.55, "slant"],
    [443.65, "mix"],
    [445.28, "drift"],
    [446.6, "fold"],
    [447.52, "slant"],
    [449.2, "mix"],
    [450.56, "fold"],
    [451.78, "jet"],
    [453.96, "beads"],
    [455.88, "needle"],
    [459.56, "drift"],
    [462.45, "hush"],
    [469.97, "column"],
    [473.86, "fork"],
    [475, "hush"],
    [476, "wall"],
    [478.29, "ring"],
    [480.07, "fork"],
    [481.75, "ring"],
    [483.17, "fork"],
    [485.48, "wall"],
    [486.82, "slant"],
    [488.31, "fork"],
    [488.61, "mix"],
    [490.06, "needle"],
    [492.5, "wall"],
    [494.45, "fork"],
    [496.12, "wall"],
    [497.96, "hush"],
    [499.03, "wall"],
    [501.08, "mix"],
    [503.91, "needle"],
    [505.35, "jet"],
    [507.12, "drift"],
    [513.64, "hush"],
    [518.92, "fold"],
    [520.84, "slant"],
    [521.2, "fold"],
    [523.6, "fold"],
    [526.06, "slant"],
    [527.11, "jet"],
    [529.16, "beads"],
    [531.1, "needle"],
    [534.78, "drift"],
    [537.36, "hush"],
    [541.48, "raft"],
    [542.65, "hush"],
    [544.3, "fork"],
    [545.7, "wall"],
    [547.25, "ring"],
    [548.05, "fork"],
    [549.87, "wall"],
    [550.6, "slant"],
    [552.45, "mix"],
    [553.93, "drift"],
    [554.36, "turn"],
    [555.02, "pair"],
    [555.8, "wall"],
    [557.08, "hush"],
    [558.07, "wall"],
    [561.86, "hush"],
    [564.02, "drift"],
    [567.4, "spout"],
    [569.62, "needle"],
    [572, "jet"],
    [574.15, "hush"],
    [575.88, "beads"],
    [577.8, "needle"],
    [581.48, "drift"],
    [585.03, "hush"],
    [590.48, "black"],
    [totalTime, "end"],
  ];

  // The 5 Hz signal describes particle loading, projected size and
  // replacement of foreground. It contains no positions or optical-flow tracks.
  const levels =
    "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_";
  const energy = [
    "0404040404040404040404040404040404040404043xCyDdIVFdFkGdFdGcFVCVEVJVGVIVDVDNDNGVAVDN9VAV9V",
    "AV9V9VBVAN8N8N9N6F5N7NEd7FAVCN7F8V7N7V7N5N8d6N6V3C4F1C5N6N5F7N2C3C3C4C2C3N2C042F2N3N2N5N4F",
    "2F4F043F3F046N4C9cBdBkCVAVBcEVBNDVCdBMAdEVFdBdElFdEdIdGVDVFVEdCV9d9V9NAVBV9V9V8M7M9V5M5J9-",
    "7-7-8z7y7x7x7w7v7v7u7u7v7u7u7uIptTlUvMvMtMvTsTmMeTbbVNSURVSUMVRVRVLVMdKUGtHVMVGUJVJV6d9zCz",
    "6_8-7x7w7w7w7x7x7w7v7w7v7v7v7u7u7wB-9z7y7y8x7y7x7v7v7vBsBxCpBqAo9w9v9-9y9w9w9wAwAw9v9wAvAx",
    "AwAvAw9w9wBnCqBrBpAwAyAoAvBoBnBqBsArBoBnBsBqBoBnVSuMxTsTgUfbacTNUNQcRUNVRVRVKVNVIcGlJVLkEd",
    "D_E-8-8z7z9_BzAyBwBwAwNjXLRMKdFzK-Ez7-7_6-9z4_0C6-6_7-7y7z7z7y5z04040404046y6y8_Az5x5x5q5L",
    "04045_7-7w7w7v7v7v7w7w7w7w7x7x7w7w7x9y8y7z7z8y8x9u9u9y9w9v9x9v9x9-7y8w7v8x7x7v8v7x8v7y7v7v",
    "8v7v8v7u8wK-RkPkO-SsRkSkWcQkUcVcPsE-Fz9y7y7x045_A_F_8_Az7z5y7-5z5z5x5x6w7y7z7x7x7w7v7v7v7x",
    "SMhcK-B-9-CpFyFzGiEoEgEgCoAv9v9vHRQVPkI-A-A-9z9y9y9-9vAwAvBoB-F-Fz8z8_Cz9q8E7VBz9w9w9v7v7v",
    "7v7w7x7v7z5y5x7x7w7w7w7w7v7v7v7v7v8w7v7v7vA-7-7z7y7w7w7w7y7-7x7y7v7y7x7v7wA-Bx5s7V5N8NENGM",
    "HMCNAc7x5x044_5_5z3x4_7t1404040404044-3t1C04040404043C6UAdDkCNDd9bEdCVDVBdCV9cAVHdAlElEVGd",
    "GdHVDVDVFVCVAd8N9VBVBVBN9d9N7M7VHcKcOcKkFlHlOdNdJcMcFdJkEdHcEcEVElDdGdEVFVGdEVDNAN5CKVpUZc",
    "ecdcWURcKkOcHcNVJdKcFdIcClJdFdGcDkEdEcGdHcBVCdBU4ENVMdMdLdMdMVMkHdGlJsItJdJlHlKdIlOlJdJdEd",
    "FlBc5N5KJkPrK-HsKlDlHdHd9V1C4CBlSkOkNlNlJkIlHsIlJkHsHsHkGdJtDlF_B-9-7z9z6_9xNsIsGs9-7y7-A-",
    "9y9x8-7z7o7o7z8w9v9vhTncqUqbgbtNvNnUnUbUVdfjfjXrXkXdYNpUrUqbuTuMhUWcRcPcUcNlPcNcNcPcNcIlPd",
    "TV9j5x5x6r7z7w7v7z7z8h9y9w9u9u8v8v9v9u9v9vD-8-8sA-4t046_C-9-9-9y9x9z7y7w7v7wRZxbpjxbocO-ZV",
    "I_M-PsQkO-UyQzJkQ-N-MzVzVrK-9V7N8_O-J-I-KzCt2N04D_JzYzUzPzJ-M-G-SzYkSzLsHlIsLkGcHlGdFdFdDN",
    "7_7d5V4V7V7zG_G-J-VrajQzIkC_I-RkQsJ-TkTkSkVcRkUcTcPsUslUSzQkQkNkOkK-NlJsKlMcLsKVLcGlDlFdIV",
    "DlFcIdCVHcDVEVFVIVFVGVDVDNFVGVAVDNAVANBV9V9VBdBN8N8NAN7N5F6NAVBd8VAVAN7F8V7N8V5F8V5d7V3N3F",
    "3C1C7N5N5F6N144CAdIkKkHkFdHcKdHlHlIdGdDdIdFVEdIdGdGVIdDlFVGdHdDU6c040404GdIkKkHkFdHcKdHlIl",
    "HdGdDdIdFVEdIdGdGVIdDlFVGdHdHtL-LzbzWzN-SsQkNzNkOkOkNsKkKlOsK-drM-drYrRzPsMtOkIrOkKkLlKlMc",
    "HdMkKdLcKdIdId3F04DNSMLNH-I-Hz8-6_6-8y6_0C3-7_7-6y7y6-8y5z0404040404H_crK-A-8-7z7-5k5_7_Cz",
    "Bz6-7z7-04045_7-6w6x7z5x8y8y8x8y5-6s7b5E7-7z5_3C7_9-7y9yQsRsF-Hz8y7y8y7dazdyQrIsEcUcTcJdBN",
    "BNFNIMFNBdB-5z7yA-7y9z9x7v9v9v8y6w7w5w5w5x2-5-6_5_2_042t5-7y7w7w7w7w7w7v8yI-GVF-By9z6z5d4C",
    "4C4C2C04D_dyPzB-9_M-MzA-CtFlDtAlF-EkFdDdHlIdDVDdGVB_FdGVEdBdDVCdAN5F2C5_6-A-9_6yAz6-5y5z5y",
    "6z5y5-6z5-0404045-5-3_044s5-5-5z3_045_5_0404044_7z6z5-5y5x5y5y5zVzfjUcIk8VAUCd6N5U041C2V6V",
    "AV8UBNBVCVDdDdCVCd7dDV7V5N3C140404045_04042_040404044C8cBdCkCVAcAcEVBNDdBdAM9dDVFdBdDlFdFd",
    "IdGVCdGVEdCVAV8V9NAVBV9V9V8M7M8V5V04045d6l5V7V7k6_5_9t6d8d7d9V8d7V7dCVBV9d3d7VAVAV6NAd7d9N",
    "8VBl5NCdBd7N7N5TAN4N5N9V6N042N043V4V04043N04040404046t7V5N2F4F4F4l5F7d2C7t5V8-NzI-L-I-G-H-",
    "H-G-D-9-4t0404B-IzL-NzI-I-J-J-HzH-H-GzMzHzI-KzH-D-C_5_8zE-D_8-6_6_C-D_9_9t7k9MBV9k7-8k7-6y",
    "As9s7c7l8-7w7x7x7_7x7y7x7w7x9kBV7VAd5N7d7V3d4d042V2C8_7-9-9z8-7-7s8-6-7-7z7-7_7z7y7-7-7-7_",
    "7-7z7-7p7nF-J-PzZzSzM-G-A_I-K-L-L-J-KzOzN-NsSkcrazPyMzMsOsVdPkO-YzWzOzL-QkTkO-ijWkNzRsPrMs",
    "LsMsGsKkFsHsIlJlJlJdDdHdIdFcIlGdFdIdGdHVCdCVDVFlDVBl9dEVCNBV9F6N5N042N0404040404040404044_",
    "CxCuBuCwBs6z5z5z7r7x7x7w7w6x7x7v7v7v7v7v7w5x5w5y5w6z5z5y5x8zBvFxCk8sBxCuExDc7z7s7r9z9wEvVX",
    "NwGwEz7-7x7zAsCjBzAwBvBwDgApAq9xApAxDuFuDuDuAuAuCuCuDuCuCuBuCuCuDuCuCuAuAuCuBuBuBuAuAuCuCu",
    "DuCuCuBuBu5y04040404043_8x7w5y4N5M5M5K5K5V5T5k5s8_5y8w7w7y5z7y7z7-7y6-7x7v7x7w7y8y7z6y5x5z",
    "5y5w5x5w5v5w5w5w5x5v5w5w5x5w5w5w5w5w5w5w5w5v5v5w5w5w5w5x5w5w5w5w5x5w5w5x5z7-7y5r7-8z7-7x7x",
    "7y7x7z7w7x7x7w7w7wGsSkMcFz9-F-A-A-4_5-8_7-9_6c7-9-7z8z7_6c7-9-7z8z7_4_8-5-6w2v4_4_2_6_QsOc",
    "H-5zCVD-Ey8-3_6_7-8-9-5c7-8z7z9-5_04AVCVBN5F0404BlGkBdA-9x7x7z5z3-04040404VcPrK-IsI_CdKlFl",
    "FdIdFlFdGdGUIdIlIlIlIdFdFVFdDdEVAdDdCdCdFdIVHVENHNDVDNCVFNBNEVGVFNDVAVBNFNBNBdBd7U4N04048N",
    "CVCV7F1C046F9F04048F1C042F040404043F2F045F4F3C3F3C04042C04042C14042C3C04041C1C0404042C1C1C",
    "0404140404OdOVMNONONHNINFFGNGFANCNANBNCF7F7F9E3N6V045V9M6t5F4b7N8N5F4_7d7N6N8VBN9N5V5N5NAd",
    "4lAlDdKcBVEdJNKVJVLVKVKVKNJVMlJNMNJNIVLlLVMNFVBVFdG-CzC_DzFzGzD-F-ljlpoccyZxYhiqiqniri_U_M",
    "_TxbxbmUjThUdUVbQcNcRVOcOcOcJcLcKkIcKkKlIcKcKcNcLkHdGlNdOcKcLcGdHkGdGcFcDdElEdGdEVDdHdGVCN",
    "CN5F4C9-9zB-C-C-8-5J7-9_7-7z8z6-8-A-D-BlByCpCqBp9w9w9zhbnUoUxMuNtUwTqTdUfbXUUNTVQcPNNdSNPV",
    "KdNUIkGdJVIVHUJVGVFdEVGcEdDVKNGNFVHVHVGVCVENDNBNHN9N0404040404040404040404LNqUfUSkQkNcNlKt",
    "IlHsHtJlIkIsIkFdKlHdB_G-7-9-7zTdtMoUhUZUUsibcrXkWkZVMdMsIsGs9-7y7-A-9y9x8-7z7o7o7z8w9v9v8y",
    "7z7w7n8z7w7v8v8v9y8y9-8y6y5x7lD-8-8sA-9-PsWcTdUcRdO-WUXVOcGt7j5y7z7z5y5w6z7q8N6_L-K-H-KzI_",
    "5_045_J-VzWzTzHzN-I-PzVrXrMzHlHkLsIdGdHdFVEdEV8d7l5d5V6V4_C-J-H-OzajSzLkB_F-O-SkOsSkRsTdSk",
    "TcRcTUUkKzlcZkQsQkMkOkLsMsLkJkMkLkLcLdIlElDdIVFdEkGdFdGcFVCVEVJVFVIVDVDNDNHVAVDN9VAV9VAV9V",
    "9VBVAN8N8N9N6F5N7NEd7FAVCN7F8V7N7V7N5F8d6N6V3C4F1C5N6N5F7N2C3C3C4C2C4N2C042F2N3N2N5N4F2F4F",
    "043F3F04042V04044d6t3_5_7y7x7w7w7v7v7x7w7v7w7y7x7w7x7x7w8x5x7-8-8x5z5x5j4J042_3_6_C_D_A_9y",
    "7z5y7-5z5y5x6x6w7y7x7y7-8z9-B-7-7z5k5-5_CzBz8-7y7-2-044_7-7x5x7y5y7x8y8x7y5-5-7V5S7-7y6_3C",
    "6_9-8z8xM-SsH-HzBy7y7y6yYzcyUrH-DUScUcMlD_FsDsItFtFlDlDdBdDdElAl8d5d6N5F2CBt6z5zAz7z8y9y8v",
    "8vAvAy5w6w5z5-5_042N5-5-5z5_044_5-3_04042_5-7z5-5z5x5y5x5zJ-dqZcNcBVAVBc9VPVQUNVMdMdLdMdLV",
    "NkHlGlJsHtJdJlHlJdIlNlJdJdEdFlBc5N5K9UDNAVANBV9V9VBdBN8N8NAN7N5F6NAVBd8VAVAN7F8V7N8V5F8V5d",
    "7V3N3F3C1C7N5N5F6N144C4C2C045N042F2C2N3N5N4N5N2F2C043F3F04BlUsWcUcVcOlTkTcYVLUD_H-PsRsJ-Tk",
    "RsTdUkQkTcUURkJzRsRsK-UkQsTdVkRkTcVUQkOznUUrRsQsNkOkL-NkJlKkMcKkMdKcGlFlEdIVFdFkHdDVGcEVCV",
    "EVIVFVHVDVDVDNGV9VDN9VANBV9N9dAVBV8N8N9N9V5F6N8NEd7NBVBN7F8V6N8V7F6N7d7N4V3F4F1C6N6N4F7N1C",
    "3C4C045l6N2N3_9-7z7x7y5y4-040404045-5_6z2l047z7y3zEVVkHyFxEtarRs9-B-7-7z5k5-5_BzBz8-7y7-2-",
    "7-7z5_3C7_9-7y9yQsRsF-Hz8y7y6y7dazdyQrHsEcUcScJdBNBNFNHMFNBNAz5x3w045z04043-6-5_5x3_6x5y3-",
    "2h5R4o4s5y5x5x5w5_5z5z5z5-5z5v5x5-5y5-047_3d0404040404048VAUCd6N5U04142V6VAV8UBVBVCVDdDdCd",
    "CV7dDV7V5N3CGVHcKlGlHlJdFdDlJVEVEdJdFlIVHdElFVGdGdDc4NHlHkKsGcGdHdEdEdEV7l7l4N5V7V5zD_GlDl",
    "HdHVDlFdHdCdHdCVEVJVGVHVGVCNDNFVEVBVCNAVANBd7V9VBdBN7N8NAN7F6F5NCd9N9VBV8F7V7N7V8V4F8V5V7V",
    "1C3F3C3F7N4F7N4F144C4C2C045N042F2N3N2F5N4N5N3F1C043F5F5w0404040404",
  ].join("");

  // Each sample packs one nonlinear load value and two three-bit quantities.
  const sampleRate = 5;
  const dynamics = Array.from({ length: energy.length / 2 }, (_, index) => {
    const load = levels.indexOf(energy[2 * index]);
    const detail = levels.indexOf(energy[2 * index + 1]);
    return [(156 * load * load) / 3969, (detail >> 3) / 7, (detail & 7) / 7];
  });

  startBackground();
})();
