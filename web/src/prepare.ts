import { captureDate, type Prepared } from "./gallery";

export const maxPhotoBytes = 32 * 1024 * 1024;

export async function taken(file: File) {
  try {
    const exifr = await import("exifr");
    const data = await exifr.parse(file, {
      pick: ["DateTimeOriginal", "OffsetTimeOriginal", "CreateDate"],
      reviveValues: false,
      gps: false,
    });
    return (
      captureDate(data?.DateTimeOriginal, data?.OffsetTimeOriginal) ||
      captureDate(data?.CreateDate, undefined)
    );
  } catch {
    return "";
  }
}

export async function prepare(
  file: File,
  timestamp?: string,
): Promise<Prepared> {
  if (file.size > maxPhotoBytes) throw new Error("Choose a photo under 32 MB.");
  const captured = timestamp ?? (await taken(file));
  const url = URL.createObjectURL(file);
  const image = new Image();
  const canvas = document.createElement("canvas");
  try {
    image.src = url;
    await image.decode();
    if (!image.naturalWidth || !image.naturalHeight)
      throw new Error("Image unavailable.");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Cannot prepare this photo.");
    function render(edge: number, quality: number) {
      const ratio = Math.min(
        1,
        edge / Math.max(image.naturalWidth, image.naturalHeight),
      );
      canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
      context!.fillStyle = "white";
      context!.fillRect(0, 0, canvas.width, canvas.height);
      context!.drawImage(image, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL("image/jpeg", quality);
      return data.startsWith("data:image/jpeg;base64,")
        ? data.split(",")[1]
        : "";
    }
    // Only the display copies are flattened. Keep the selected file for the private archive.
    const thumb = [240, 184, 128, 96].reduce(
      (saved, n) => (saved && saved.length <= 21840 ? saved : render(n, 0.65)),
      "",
    );
    if (!thumb || thumb.length > 21840)
      throw new Error("Could not make a preview.");
    for (const [edge, quality] of [
      [1440, 0.84],
      [1200, 0.76],
      [960, 0.7],
      [768, 0.62],
      [640, 0.5],
    ]) {
      const jpeg = render(edge, quality);
      if (jpeg && jpeg.length <= 327680) {
        for (const [size, q] of [
          [800, 0.78],
          [720, 0.68],
          [640, 0.55],
          [480, 0.45],
        ]) {
          const medium = render(size, q);
          if (medium && medium.length <= 122880)
            return { file, medium, jpeg, thumb, captured };
        }
      }
    }
    throw new Error("Choose a smaller photo.");
  } finally {
    // Release decoded pixels between files in a phone-sized memory budget.
    image.removeAttribute("src");
    canvas.width = canvas.height = 1;
    URL.revokeObjectURL(url);
  }
}
