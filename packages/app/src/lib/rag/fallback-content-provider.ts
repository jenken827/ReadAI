import { resolveDesktopDataPath } from "@/lib/storage/desktop-library-root";
import { setFallbackContentProvider } from "@readai/core/ai";
import type { Book } from "@readai/core/types";
import { extractBookChapters } from "./book-extractor";

export function registerDesktopFallbackContentProvider(): void {
  setFallbackContentProvider({
    async getChapters(book: Book) {
      const filePath = await resolveDesktopDataPath(book.filePath);
      return extractBookChapters(filePath);
    },
  });
}
