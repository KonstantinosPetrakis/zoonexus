// Plain browser-side probe injected verbatim via Playwright addInitScript({ content }).
// Kept as plain JavaScript so tsx/esbuild never injects helper references like __name.
(function () {
  window.__zoonexusHitchInit = function (config) {
    if (window.__zoonexusHitchProbe && window.__zoonexusHitchProbe.ready) return;

    const thresholdMs = config.thresholdMs;
    const minFps = config.minFps;

    if (typeof performance.setResourceTimingBufferSize === 'function') {
      performance.setResourceTimingBufferSize(5000);
    }

    const state = {
      ready: true,
      thresholdMs,
      minFps,
      sessionStartPerfMs: performance.now(),
      shaderLabelByShader: new WeakMap(),
      programLabelsByProgram: new WeakMap(),
      compiledShaderRing: [],
      slowGlRing: [],
      loafRing: [],
      consoleRing: [],
      compileShaderCount: 0,
      linkProgramCount: 0,
      lastHiddenPerfMs: document.hidden ? performance.now() : -1,
      wasHiddenSinceLastFrame: document.hidden,
      pendingHitches: [],
      activeEpisode: null,
      inRotation: false,
      nextHitchId: 1,
      babylonAttached: false,
      gameClientAttached: false,
      lastHudFps: 0,
      summary: {
        totalFrames: 0,
        sumFrameMs: 0,
        below100Frames: 0,
        below60Frames: 0,
        below30Frames: 0,
        hitchesOverThreshold: 0,
        worstFrameMs: 0,
        buckets: {
          under6ms: 0,
          ms6to10: 0,
          ms10to16: 0,
          ms16to33: 0,
          ms33to50: 0,
          ms50to100: 0,
          ms100to250: 0,
          ms250to500: 0,
          ms500to1000: 0,
          over1000ms: 0,
        },
      },
      peekStatus: null,
      beginRotation: null,
      drain: null,
      getDiagnostics: null,
    };

    function pushRing(arr, item, maxLen) {
      arr.push(item);
      if (arr.length > maxLen) arr.splice(0, arr.length - maxLen);
    }

    function extractShaderLabel(source) {
      const nameMatch = /#define\s+SHADER_NAME\s+([^\r\n]+)/.exec(source);
      if (nameMatch && nameMatch[1]) return nameMatch[1].trim().slice(0, 64);
      const commentMatch = /\/\/\s*([^\r\n]{3,60})/.exec(source);
      if (commentMatch && commentMatch[1]) return commentMatch[1].trim();
      return 'len=' + source.length;
    }

    function compactStack() {
      const raw = new Error().stack;
      if (!raw) return undefined;
      return raw
        .split('\n')
        .slice(2, 7)
        .map(function (line) {
          return line.trim().replace(/^at\s+/, '');
        })
        .join(' <- ');
    }

    function recordSlowGl(method, t0, detail) {
      const dt = performance.now() - t0;
      if (dt < 1) return;
      pushRing(
        state.slowGlRing,
        {
          method,
          startPerfMs: t0,
          durationMs: Number(dt.toFixed(2)),
          detail,
          stack: dt >= 5 ? compactStack() : undefined,
        },
        200
      );
    }

    function patchContextProto(proto) {
      if (!proto) return;

      const origShaderSource = proto.shaderSource;
      proto.shaderSource = function (shader, source) {
        if (shader && typeof source === 'string') {
          state.shaderLabelByShader.set(shader, extractShaderLabel(source));
        }
        return origShaderSource.call(this, shader, source);
      };

      const origAttachShader = proto.attachShader;
      proto.attachShader = function (program, shader) {
        const label = state.shaderLabelByShader.get(shader);
        if (program && label) {
          const existing = state.programLabelsByProgram.get(program) || [];
          if (existing.indexOf(label) === -1) existing.push(label);
          state.programLabelsByProgram.set(program, existing);
        }
        return origAttachShader.call(this, program, shader);
      };

      const origCompileShader = proto.compileShader;
      proto.compileShader = function (shader) {
        state.compileShaderCount++;
        const t0 = performance.now();
        const res = origCompileShader.call(this, shader);
        recordSlowGl('compileShader', t0, state.shaderLabelByShader.get(shader));
        return res;
      };

      const origLinkProgram = proto.linkProgram;
      proto.linkProgram = function (program) {
        state.linkProgramCount++;
        const t0 = performance.now();
        const res = origLinkProgram.call(this, program);
        const labels = state.programLabelsByProgram.get(program);
        const label = labels ? labels.join('+') : 'unknown';
        pushRing(state.compiledShaderRing, { perfMs: t0, label }, 120);
        recordSlowGl('linkProgram', t0, label);
        return res;
      };

      const origGetProgramParameter = proto.getProgramParameter;
      proto.getProgramParameter = function (program, pname) {
        const t0 = performance.now();
        const res = origGetProgramParameter.call(this, program, pname);
        const labels = state.programLabelsByProgram.get(program);
        recordSlowGl('getProgramParameter', t0, labels ? labels.join('+') : undefined);
        return res;
      };

      const origGetShaderParameter = proto.getShaderParameter;
      proto.getShaderParameter = function (shader, pname) {
        const t0 = performance.now();
        const res = origGetShaderParameter.call(this, shader, pname);
        recordSlowGl('getShaderParameter', t0, state.shaderLabelByShader.get(shader));
        return res;
      };

      function wrapMethod(name, getDetail) {
        const orig = proto[name];
        if (typeof orig !== 'function') return;
        proto[name] = function () {
          const t0 = performance.now();
          const res = orig.apply(this, arguments);
          recordSlowGl(name, t0, getDetail ? getDetail(arguments) : undefined);
          return res;
        };
      }

      wrapMethod('texImage2D', function (args) {
        return typeof args[3] === 'number' && typeof args[4] === 'number'
          ? args[3] + 'x' + args[4]
          : undefined;
      });
      wrapMethod('texSubImage2D');
      wrapMethod('bufferData');
      wrapMethod('readPixels');
      wrapMethod('finish');
      wrapMethod('flush');
    }

    if (typeof WebGL2RenderingContext !== 'undefined') {
      patchContextProto(WebGL2RenderingContext.prototype);
    }
    if (typeof WebGLRenderingContext !== 'undefined') {
      patchContextProto(WebGLRenderingContext.prototype);
    }

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        state.lastHiddenPerfMs = performance.now();
        state.wasHiddenSinceLastFrame = true;
      } else {
        state.wasHiddenSinceLastFrame = true;
      }
    });

    if (typeof PerformanceObserver !== 'undefined') {
      try {
        const loafObs = new PerformanceObserver(function (list) {
          const entries = list.getEntries();
          for (let i = 0; i < entries.length; i++) {
            const e = entries[i];
            pushRing(
              state.loafRing,
              {
                kind: 'loaf',
                startPerfMs: e.startTime,
                durationMs: Number(e.duration.toFixed(2)),
                blockingDurationMs:
                  typeof e.blockingDuration === 'number'
                    ? Number(e.blockingDuration.toFixed(2))
                    : undefined,
                scripts: Array.isArray(e.scripts)
                  ? e.scripts.slice(0, 6).map(function (s) {
                      return {
                        invoker: s.invoker || '',
                        sourceURL: s.sourceURL || '',
                        sourceFunctionName: s.sourceFunctionName || '',
                        durationMs: Number((s.duration || 0).toFixed(2)),
                      };
                    })
                  : undefined,
              },
              120
            );
          }
        });
        loafObs.observe({ type: 'long-animation-frame', buffered: true });
      } catch (_err) {
        try {
          const ltObs = new PerformanceObserver(function (list) {
            const entries = list.getEntries();
            for (let i = 0; i < entries.length; i++) {
              const entry = entries[i];
              pushRing(
                state.loafRing,
                {
                  kind: 'longtask',
                  startPerfMs: entry.startTime,
                  durationMs: Number(entry.duration.toFixed(2)),
                },
                120
              );
            }
          });
          ltObs.observe({ type: 'longtask', buffered: true });
        } catch (_err2) {
          // Observer unavailable.
        }
      }
    }

    const origWarn = console.warn;
    console.warn = function () {
      const parts = [];
      for (let i = 0; i < arguments.length; i++) parts.push(String(arguments[i]));
      pushRing(
        state.consoleRing,
        {
          level: 'warn',
          text: parts.join(' ').slice(0, 180),
          perfMs: performance.now(),
        },
        60
      );
      return origWarn.apply(console, arguments);
    };

    const origError = console.error;
    console.error = function () {
      const parts = [];
      for (let i = 0; i < arguments.length; i++) parts.push(String(arguments[i]));
      pushRing(
        state.consoleRing,
        {
          level: 'error',
          text: parts.join(' ').slice(0, 180),
          perfMs: performance.now(),
        },
        60
      );
      return origError.apply(console, arguments);
    };

    let babylonMod = null;
    let gameClientMod = null;
    let attachedScene = null;
    let sceneTimers = null;
    let engineTimers = null;
    let lastGpuSampleCount = 0;
    let lastGpuMs = null;
    let prevMeshes = 0;
    let prevMaterials = 0;
    let prevTextures = 0;
    let prevDroppedTicks = 0;

    async function tryAttachScene() {
      if (!babylonMod) {
        const resources = performance.getEntriesByType('resource');
        let babylonUrl = null;
        for (let i = 0; i < resources.length; i++) {
          if (/@babylonjs_core\.js(?:\?|$)/.test(resources[i].name)) {
            babylonUrl = resources[i].name;
            break;
          }
        }
        if (babylonUrl) {
          try {
            babylonMod = await import(babylonUrl);
          } catch (_err) {
            // Retry on next poll.
          }
        }
      }
      if (!gameClientMod) {
        try {
          gameClientMod = await import('/src/network/game_client.ts');
          state.gameClientAttached = Boolean(gameClientMod && gameClientMod.gameClient);
        } catch (_err) {
          // Optional if not running Vite dev server.
        }
      }
      const currentScene =
        babylonMod && babylonMod.EngineStore ? babylonMod.EngineStore.LastCreatedScene : null;
      if (currentScene && !currentScene.isDisposed && currentScene !== attachedScene && babylonMod) {
        if (sceneTimers) sceneTimers.dispose();
        if (engineTimers) engineTimers.dispose();
        attachedScene = currentScene;
        const engine = currentScene.getEngine();
        const st = new babylonMod.SceneInstrumentation(currentScene);
        st.captureFrameTime = true;
        st.captureRenderTime = true;
        st.captureAnimationsTime = true;
        st.captureActiveMeshesEvaluationTime = true;
        st.captureRenderTargetsRenderTime = true;
        const et = new babylonMod.EngineInstrumentation(engine);
        et.captureGPUFrameTime = Boolean(engine.getCaps && engine.getCaps().timerQuery);
        sceneTimers = st;
        engineTimers = et;
        lastGpuSampleCount = et.gpuFrameTimeCounter.count;
        lastGpuMs = null;
        prevMeshes = currentScene.meshes.length;
        prevMaterials = currentScene.materials.length;
        prevTextures = currentScene.textures.length;
        state.babylonAttached = true;
      } else if (attachedScene && attachedScene.isDisposed) {
        if (sceneTimers) sceneTimers.dispose();
        if (engineTimers) engineTimers.dispose();
        attachedScene = null;
        sceneTimers = null;
        engineTimers = null;
        state.babylonAttached = false;
      }
    }

    function readHeapMB() {
      const mem = performance.memory;
      return mem ? Number((mem.usedJSHeapSize / (1024 * 1024)).toFixed(2)) : null;
    }

    function classifySeverity(worstFrameMs, minHudFpsVal) {
      if (worstFrameMs >= 250) return 'freeze';
      if (worstFrameMs >= 33.33 || minHudFpsVal <= 30) return 'severe';
      if (worstFrameMs >= 16.67 || minHudFpsVal <= 60) return 'moderate';
      return 'minor';
    }

    function flushEpisode() {
      const ep = state.activeEpisode;
      if (!ep) return;
      state.activeEpisode = null;

      if (!ep.wasHidden) {
        state.summary.hitchesOverThreshold++;
      }

      const winStart = ep.startPerfMs - 10;
      const winEnd = ep.endPerfMs + 10;
      const webglSlowCalls = state.slowGlRing.filter(function (c) {
        return c.startPerfMs + c.durationMs >= winStart && c.startPerfMs <= winEnd;
      });
      const loafEntries = state.loafRing.filter(function (l) {
        return l.startPerfMs + l.durationMs >= winStart && l.startPerfMs <= winEnd;
      });
      const consoleEvents = state.consoleRing.filter(function (c) {
        return c.perfMs >= winStart - 200 && c.perfMs <= winEnd;
      });
      const compiledShaders = state.compiledShaderRing
        .filter(function (c) {
          return c.perfMs >= winStart && c.perfMs <= winEnd;
        })
        .map(function (c) {
          return c.label;
        });

      const worstMs = Number(ep.worstFrameMs.toFixed(2));
      const avgMs = Number((ep.sumSlowFrameMs / Math.max(1, ep.slowFrameCount)).toFixed(2));
      const episodeDurationMs = Number(
        Math.max(ep.worstFrameMs, ep.endPerfMs - ep.startPerfMs).toFixed(2)
      );
      const minInstantFps = Number((1000 / Math.max(0.1, worstMs)).toFixed(1));
      const severity = classifySeverity(worstMs, ep.minHudFps);

      const babylonOut = ep.worstBabylon
        ? Object.assign({}, ep.worstBabylon, {
            meshDelta: ep.meshDelta,
            materialDelta: ep.materialDelta,
            textureDelta: ep.textureDelta,
          })
        : null;

      state.pendingHitches.push({
        id: state.nextHitchId++,
        severity,
        sessionElapsedMs: Math.round(ep.startPerfMs - state.sessionStartPerfMs),
        wallTimeIso: new Date().toISOString(),
        startPerfMs: ep.startPerfMs,
        endPerfMs: ep.endPerfMs,
        frameMs: worstMs,
        avgFrameMs: avgMs,
        minInstantFps,
        minHudFps: ep.minHudFps,
        episodeDurationMs,
        slowFrameCount: ep.slowFrameCount,
        wasHiddenDuringFrame: ep.wasHidden,
        gamePhase: ep.gamePhase,
        babylon: babylonOut,
        heap: {
          beforeMB: ep.heapBeforeMB,
          afterMB: ep.heapAfterMB,
          deltaMB:
            ep.heapBeforeMB !== null && ep.heapAfterMB !== null
              ? Number((ep.heapAfterMB - ep.heapBeforeMB).toFixed(2))
              : null,
        },
        shaderCompilesInFrame: {
          compileShader: ep.compileShader,
          linkProgram: ep.linkProgram,
          shaders: compiledShaders,
        },
        webglSlowCalls,
        loafEntries,
        consoleEvents,
        network: ep.network,
      });

      if (state.pendingHitches.length > 120) {
        state.pendingHitches.splice(0, state.pendingHitches.length - 120);
      }
    }

    let prevFramePerfMs = null;
    let emaFrameMs = 8.0;
    let prevHeapMB = readHeapMB();
    let prevCompileShader = state.compileShaderCount;
    let prevLinkProgram = state.linkProgramCount;

    function tick() {
      const now = performance.now();
      const heapMB = readHeapMB();

      if (state.inRotation) {
        prevFramePerfMs = null;
        prevHeapMB = heapMB;
        prevCompileShader = state.compileShaderCount;
        prevLinkProgram = state.linkProgramCount;
        requestAnimationFrame(tick);
        return;
      }

      if (engineTimers) {
        const gpuCounter = engineTimers.gpuFrameTimeCounter;
        if (gpuCounter.count !== lastGpuSampleCount) {
          lastGpuMs = Number((gpuCounter.current / 1000000).toFixed(2));
          lastGpuSampleCount = gpuCounter.count;
        }
      }

      if (prevFramePerfMs !== null) {
        const dt = now - prevFramePerfMs;
        const s = state.summary;
        const wasHidden = state.wasHiddenSinceLastFrame || document.hidden;
        state.wasHiddenSinceLastFrame = document.hidden;

        const curMeshes = attachedScene ? attachedScene.meshes.length : 0;
        const curMaterials = attachedScene ? attachedScene.materials.length : 0;
        const curTextures = attachedScene ? attachedScene.textures.length : 0;
        const meshDelta = curMeshes - prevMeshes;
        const materialDelta = curMaterials - prevMaterials;
        const textureDelta = curTextures - prevTextures;
        const compilesDelta = state.compileShaderCount - prevCompileShader;
        const linksDelta = state.linkProgramCount - prevLinkProgram;

        if (!wasHidden) {
          emaFrameMs = emaFrameMs * 0.9 + dt * 0.1;
          s.totalFrames++;
          s.sumFrameMs += dt;
          if (dt > 10.0) s.below100Frames++;
          if (dt > 16.67) s.below60Frames++;
          if (dt > 33.33) s.below30Frames++;
          if (dt > s.worstFrameMs) s.worstFrameMs = dt;

          if (dt < 6) s.buckets.under6ms++;
          else if (dt < 10) s.buckets.ms6to10++;
          else if (dt < 16.67) s.buckets.ms10to16++;
          else if (dt < 33.33) s.buckets.ms16to33++;
          else if (dt < 50) s.buckets.ms33to50++;
          else if (dt < 100) s.buckets.ms50to100++;
          else if (dt < 250) s.buckets.ms100to250++;
          else if (dt < 500) s.buckets.ms250to500++;
          else if (dt < 1000) s.buckets.ms500to1000++;
          else s.buckets.over1000ms++;
        }

        const perfMon =
          gameClientMod && gameClientMod.gameClient ? gameClientMod.gameClient.perfMonitor : null;
        const ns = perfMon ? perfMon.getStats() : null;
        const hudFps =
          ns && ns.fps > 0 ? ns.fps : Math.round(1000 / Math.max(0.1, emaFrameMs));
        state.lastHudFps = hudFps;

        const isSlowFrame = dt >= state.thresholdMs;

        if (isSlowFrame) {
          const bjsSnap =
            attachedScene && sceneTimers
              ? {
                  jsFrameMs: Number(sceneTimers.frameTimeCounter.current.toFixed(2)),
                  animMs: Number(sceneTimers.animationsTimeCounter.current.toFixed(2)),
                  activeMeshesMs: Number(
                    sceneTimers.activeMeshesEvaluationTimeCounter.current.toFixed(2)
                  ),
                  renderTargetsMs: Number(
                    sceneTimers.renderTargetsRenderTimeCounter.current.toFixed(2)
                  ),
                  drawMs: Number(sceneTimers.renderTimeCounter.current.toFixed(2)),
                  gpuMs: lastGpuMs,
                  drawCalls: sceneTimers.drawCallsCounter.current,
                  activeMeshes: attachedScene.getActiveMeshes().length,
                  activeTris: Math.round(attachedScene.getActiveIndices() / 3),
                  activeBones: attachedScene.getActiveBones(),
                  totalMeshes: curMeshes,
                  totalMaterials: curMaterials,
                  totalTextures: curTextures,
                  meshDelta,
                  materialDelta,
                  textureDelta,
                }
              : null;

          const net = ns
            ? {
                pingMs: Number(ns.rawPingMs.toFixed(1)),
                snapshotJitterMs: Number(ns.snapshotJitterMs.toFixed(1)),
                serverTickMs: Number(ns.serverTickMs.toFixed(1)),
                droppedTicksDelta: ns.droppedTicks - prevDroppedTicks,
              }
            : null;
          if (ns) prevDroppedTicks = ns.droppedTicks;

          const isLoadingOverlayVisible = Boolean(document.querySelector('.arena-loading'));
          const phase =
            attachedScene && attachedScene.getActiveMeshes().length > 0 && !isLoadingOverlayVisible
              ? 'arena'
              : 'lobby_or_loading';
          const ep = state.activeEpisode;
          if (
            ep &&
            ep.gamePhase === phase &&
            ep.wasHidden === wasHidden &&
            prevFramePerfMs - ep.lastSlowPerfMs <= 250 &&
            now - ep.startPerfMs <= 2500
          ) {
            ep.lastSlowPerfMs = now;
            ep.endPerfMs = now;
            ep.sumSlowFrameMs += dt;
            ep.slowFrameCount++;
            if (hudFps < ep.minHudFps) ep.minHudFps = hudFps;
            if (dt > ep.worstFrameMs) {
              ep.worstFrameMs = dt;
              ep.worstBabylon = bjsSnap;
            }
            ep.meshDelta += meshDelta;
            ep.materialDelta += materialDelta;
            ep.textureDelta += textureDelta;
            ep.heapAfterMB = heapMB;
            ep.compileShader += compilesDelta;
            ep.linkProgram += linksDelta;
            if (net) ep.network = net;
          } else {
            if (ep) flushEpisode();
            state.activeEpisode = {
              startPerfMs: prevFramePerfMs,
              lastSlowPerfMs: now,
              endPerfMs: now,
              worstFrameMs: dt,
              sumSlowFrameMs: dt,
              slowFrameCount: 1,
              minHudFps: hudFps,
              wasHidden,
              gamePhase: phase,
              worstBabylon: bjsSnap,
              meshDelta,
              materialDelta,
              textureDelta,
              heapBeforeMB: prevHeapMB,
              heapAfterMB: heapMB,
              compileShader: compilesDelta,
              linkProgram: linksDelta,
              network: net,
            };
          }

          if (dt >= 250) {
            flushEpisode();
          }
        } else if (state.activeEpisode && now - state.activeEpisode.lastSlowPerfMs > 250) {
          flushEpisode();
        }

        prevMeshes = curMeshes;
        prevMaterials = curMaterials;
        prevTextures = curTextures;
      }

      prevFramePerfMs = now;
      prevHeapMB = heapMB;
      prevCompileShader = state.compileShaderCount;
      prevLinkProgram = state.linkProgramCount;

      requestAnimationFrame(tick);
    }

    state.peekStatus = function () {
      let hasSevereOrFreeze = false;
      for (let i = 0; i < state.pendingHitches.length; i++) {
        const item = state.pendingHitches[i];
        if (!item.wasHiddenDuringFrame && (item.severity === 'freeze' || item.severity === 'severe')) {
          hasSevereOrFreeze = true;
          break;
        }
      }
      return {
        pendingCount: state.pendingHitches.length,
        hasSevereOrFreeze,
        babylonAttached: state.babylonAttached,
        totalFrames: state.summary.totalFrames,
        lastHudFps: state.lastHudFps,
      };
    };

    state.beginRotation = function () {
      flushEpisode();
      state.inRotation = true;
      prevFramePerfMs = null;
    };

    state.drain = function (flushActive) {
      if (flushActive) flushEpisode();
      state.inRotation = false;
      prevFramePerfMs = null;
      const now = performance.now();
      const hitches = state.pendingHitches.splice(0, state.pendingHitches.length);
      const s = state.summary;
      const sessionSeconds = Math.max(0.01, (now - state.sessionStartPerfMs) / 1000);
      return {
        perfNowMs: now,
        hitches,
        summary: {
          totalFrames: s.totalFrames,
          sessionSeconds: Number(sessionSeconds.toFixed(1)),
          avgFps:
            s.sumFrameMs > 0 ? Number(((1000 * s.totalFrames) / s.sumFrameMs).toFixed(1)) : 0,
          below100Frames: s.below100Frames,
          below60Frames: s.below60Frames,
          below30Frames: s.below30Frames,
          hitchesOverThreshold: s.hitchesOverThreshold,
          worstFrameMs: Number(s.worstFrameMs.toFixed(2)),
          buckets: Object.assign({}, s.buckets),
        },
      };
    };

    state.getDiagnostics = function () {
      return {
        ready: true,
        totalFrames: state.summary.totalFrames,
        babylonAttached: state.babylonAttached,
        gameClientAttached: state.gameClientAttached,
        lastHudFps: state.lastHudFps,
      };
    };

    window.__zoonexusHitchProbe = state;

    void tryAttachScene();
    setInterval(function () {
      void tryAttachScene();
    }, 1000);
    requestAnimationFrame(tick);
  };
})();
