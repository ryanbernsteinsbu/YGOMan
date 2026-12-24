import NextLink from "next/link";
import type { ComponentProps } from "react";

/** Every page here is made for one person, so fetching links ahead would only run the server for nothing, up to 27 times a page. */
export const Link = (props: ComponentProps<typeof NextLink>) => <NextLink prefetch={false} {...props} />;
