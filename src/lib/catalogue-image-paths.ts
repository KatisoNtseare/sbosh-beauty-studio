export function isLocalCatalogueImagePath(value: unknown): value is string {
  return typeof value === "string"
    && /^\/data\/services_images\/[A-Za-z0-9][A-Za-z0-9._-]*\.(?:jpg|jpeg|png|webp)$/i.test(value);
}
