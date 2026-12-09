/** Ends a script animation for good. WebKit keeps an animation, and the
 * element it moves, for as long as the animation has a timeline, even after
 * `cancel()` and after the element has left the document. Without a timeline
 * the collector can free both. */
export function releaseAnimation(animation: Animation | null | undefined) {
  if (!animation) return;
  animation.cancel();
  animation.timeline = null;
}

/** How often ended animations are looked for, in milliseconds. */
const CHECK_INTERVAL = 1_000;
/** The most animations one check reads, so that a long session's checks stay
 * short. The next check continues where this one stopped. */
const CHECK_LIMIT = 5_000;

const ended = ({ playState }: Animation) =>
  playState === "idle" || playState === "finished";

/** Frees every script animation that has ended on an element that has left
 * the document, for the animations no caller can pass to `releaseAnimation`:
 * a library starts them and keeps the only reference. An ended animation
 * shows nothing on an element outside the document. The element must be
 * outside it on two checks in a row, so an element on its way to another
 * place keeps its animation. Returns a function that stops the checks. */
export function releaseEndedAnimations() {
  const started = new Set<WeakRef<Animation>>();
  const outside = new WeakSet<Animation>();
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (...options) {
    const animation = animate.apply(this, options);
    started.add(new WeakRef(animation));
    return animation;
  };
  let unchecked = started.values();
  const timer = setInterval(() => {
    for (let checked = 0; checked < CHECK_LIMIT; checked++) {
      const { value: reference, done } = unchecked.next();
      if (done) {
        unchecked = started.values();
        return;
      }
      const animation = reference.deref();
      const target = (animation?.effect as KeyframeEffect | null | undefined)
        ?.target;
      // Without a target the animation keeps no element.
      if (!animation || !target) started.delete(reference);
      else if (target.isConnected || !ended(animation))
        outside.delete(animation);
      else if (!outside.has(animation)) outside.add(animation);
      else {
        started.delete(reference);
        releaseAnimation(animation);
      }
    }
  }, CHECK_INTERVAL);
  return () => {
    clearInterval(timer);
    Element.prototype.animate = animate;
  };
}
