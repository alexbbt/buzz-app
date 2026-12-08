import { Children, type ComponentProps } from "react";

/**
 * A single row of items that scrolls sideways instead of wrapping, such as a
 * message's link previews. Each item keeps its own width, up to most of the
 * row, so the next one always peeks in to show there is more. The row keeps
 * room for focus rings inside its scrollport.
 */
export function ScrollRow({
  children,
  ...props
}: Omit<ComponentProps<"div">, "className">) {
  return (
    <div {...props} data-buzz-ui="" className="buzz-scroll-row">
      {Children.map(children, (child) =>
        child == null || child === false ? null : (
          <div className="buzz-scroll-row-item">{child}</div>
        ),
      )}
    </div>
  );
}
