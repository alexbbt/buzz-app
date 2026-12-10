import { tripPhotos } from "./data";
import { PhotoMasonry } from "./photo-masonry";
import { daily, herald, Placed, science } from "./scenarios";

const counts = [1, 2, 3, 5, 10];

/** Your message with 1 to 10 photos and three links, one panel each, as wide
 * as the window: the text, the masonry, then the row's own small link rail. */
export function MasonryPanels() {
  return (
    <div className="masonry-panels" id="masonry">
      {counts.map((count) => {
        const items = tripPhotos.slice(0, count);
        return (
          <section
            key={count}
            className="option masonry-panel"
            aria-label={`${count} photo${count === 1 ? "" : "s"}`}
          >
            <h2 className="text-label option-label">
              {count} photo{count === 1 ? "" : "s"}
            </h2>
            <div className="messages">
              <Placed
                example={{
                  id: `masonry-${count}`,
                  from: "me",
                  text: `Photos from the coast walk ${daily} ${science} ${herald}`,
                }}
                block={<PhotoMasonry items={items} own />}
              />
            </div>
          </section>
        );
      })}
    </div>
  );
}
