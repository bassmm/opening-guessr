const OMEGA = (2 * Math.PI) / 0.3; // critically damped spring, ~0.3s response
const reducedMotion = () =>
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

window.Alpine.data("slideTabs", ({ active }) => ({
            aiming: null,
            frame: 0,
            springs: {
                left: { x: 0, v: 0 },
                width: { x: 0, v: 0 },
            },

            init() {
                this.$nextTick(() => this.place(active()));
                this._onResize = () => this.place(this.aiming ?? active());
                window.addEventListener("resize", this._onResize);
                // Catches layout changes the window event misses (hidden -> shown, font swap).
                this._ro = new ResizeObserver(() => {
                    if (!this.aiming) this.place(active());
                });
                this._ro.observe(this.$el);
                this.$watch(active, (value) => {
                    if (!this.aiming) this.springTo(value);
                });
            },

            destroy() {
                window.removeEventListener("resize", this._onResize);
                this._ro?.disconnect();
                cancelAnimationFrame(this.frame);
            },

            measure(value) {
                const el = this.$refs[`tab-${value}`];
                return el && el.offsetWidth
                    ? { left: el.offsetLeft, width: el.offsetWidth }
                    : null;
            },

            write() {
                const el = this.$refs.thumb;
                if (!el) return;
                el.style.left = `${this.springs.left.x}px`;
                el.style.width = `${this.springs.width.x}px`;
            },

            place(value) {
                const m = this.measure(value);
                if (!m) return;
                cancelAnimationFrame(this.frame);
                this.frame = 0;
                this.springs.left = { x: m.left, v: 0 };
                this.springs.width = { x: m.width, v: 0 };
                this.write();
            },

            springTo(value) {
                const m = this.measure(value);
                if (!m) return;
                cancelAnimationFrame(this.frame);
                this.frame = 0;
                if (reducedMotion()) {
                    this.springs.left = { x: m.left, v: 0 };
                    this.springs.width = { x: m.width, v: 0 };
                    this.write();
                    return;
                }
                const target = { left: m.left, width: m.width };
                let last = performance.now();
                const step = (now) => {
                    let moving = false;
                    const dt = Math.min((now - last) / 1000, 1 / 30);
                    last = now;
                    for (const key of ["left", "width"]) {
                        const s = this.springs[key];
                        s.v += (-OMEGA * OMEGA * (s.x - target[key]) - 2 * OMEGA * s.v) * dt;
                        s.x += s.v * dt;
                        if (Math.abs(s.x - target[key]) < 0.5 && Math.abs(s.v) < 20) {
                            s.x = target[key];
                            s.v = 0;
                        } else {
                            moving = true;
                        }
                    }
                    this.write();
                    this.frame = moving ? requestAnimationFrame(step) : 0;
                };
                this.frame = requestAnimationFrame(step);
            },

            aim(event, value) {
                if (event.button !== 0 || value === active()) return;
                this.aiming = value;
                this.springTo(value);
            },

            commit(event, value) {
                if (event.button !== 0 || this.aiming !== value) return;
                this.aiming = null;
                this.$dispatch("select", { value });
            },

            // Keyboard Enter/Space produce a click with detail 0; pointer clicks are already handled on pointerup.
            activate(event, value) {
                if (event.detail === 0) this.$dispatch("select", { value });
            },

            settle() {
                if (this.aiming) this.cancel();
            },

            // Inactive tabs are tabindex -1 (ARIA tabs pattern), so arrows move focus.
            focusStep(dir) {
                const tabs = [...this.$el.querySelectorAll('[role="tab"]:not([disabled])')];
                const index = tabs.indexOf(document.activeElement);
                if (index >= 0) tabs[(index + dir + tabs.length) % tabs.length]?.focus();
            },

            cancel() {
                if (!this.aiming) return;
                this.aiming = null;
                this.springTo(active());
            },
        }));
