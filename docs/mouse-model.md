# CRDRAKO KO ONE preview asset

The user requested reuse of the existing KO ONE mouse from the local Kyuu project. The Driverless model is extracted from `Kyuu/preview/wallhack-webgl/assets/models/iwa-grip-mouse-overview.glb`, retaining only its `Supplied_Mouse_Display_Carrier` mouse mesh. The four separately modeled IWA grip patches were excluded.

`scripts/prepare-mouse-model.mjs` decodes the existing Draco geometry offline, preserves the original position, normal and index arrays, and exports an ordinary GLB. It checks the arrays' SHA-256 before and after export. No mouse shell was regenerated or simplified. The resulting model has 71,368 triangles; its provenance and checksums are recorded in `public/models/crdrako-ko-one.provenance.json`.

Recreate the asset with `node scripts/prepare-mouse-model.mjs`. The script defaults to the sibling Kyuu project and its installed glTF Transform tools; an alternative source GLB and tool `node_modules` directory can be supplied as its first and second arguments. This preparation tool is not needed to build or run Driverless. It does not read the original STL from the private location mentioned in the Kyuu source script.

The connection screen uses only `public/images/mouse/ceramic.png` as a decorative illustration. There are no finish controls. After a device is selected, the illustration disappears so it cannot be mistaken for a picture of the connected device. No Three.js, WebGL, model loading, rotation, or rendering loop is used at runtime. The original geometry is kept in ignored `vendor/geometry/` and is not deployed or committed. Earlier graphite and titanium assets remain historical references, not active UI options or verified physical product variants.
