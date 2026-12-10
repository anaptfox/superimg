/** Keep authored parts traceable in SuperImg inspection and hit testing. */
export function studyPart(study: string, entity: string, blockId = entity) {
  const file = `examples/showcase/lantern-studies/${study}/${study}.media.ts`;
  return { entity, sourceRef: `${file}#${blockId}`, semantic: { origin: { file, blockId } } };
}
