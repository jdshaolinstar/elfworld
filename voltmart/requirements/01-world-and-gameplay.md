# 01. World and gameplay

## Goal

Walking through VoltMart should feel like moving through a modern open-world game that happens to take place in one store.

## Store layout

The store is a single 40 m wide by 30 m deep room. The entrance is on the south wall.

```text
                         NORTH
+--------------------------------------------------+
|  AISLE 1     AISLE 2      AISLE 3      AISLE 4   |
|  Video       Appliances   Electronics  Office    |
|  Games                                 Supplies  |
|  | |  | |    | |  | |     | |  | |     | |  | |   |
|  | |  | |    | |  | |     | |  | |     | |  | |   |
|  | |  | |    | |  | |     | |  | |     | |  | |   |
|                                                  |
|               MAIN WALKWAY                       |
|                                                  |
|  REGISTERS                     FEATURED DISPLAY  |
+--------------------[ ENTRANCE ]------------------+
                         SOUTH
```

- **WORLD-1 (Must)** Each aisle has two facing shelf runs with a walkway at least 3 m wide between them.
- **WORLD-2 (Must)** Each aisle has a large overhead sign with its number and name, readable from the main walkway.
- **WORLD-3 (Must)** Each aisle has its own accent color and lighting, so it is recognizable without reading the sign.
- **WORLD-4 (Must)** Shelves show every product in the catalog at a fixed slot, with a price tag. Out-of-stock slots look empty.
- **WORLD-5 (Must)** The layout loads from a data file, so aisles can move without code changes.
- **WORLD-6 (Should)** The featured display shows one product from each aisle.
- **WORLD-7 (Should)** Four to eight ambient shoppers and two staff characters walk around. They never block a path for more than 3 seconds.

## Look and feel

- **LOOK-1 (Must)** Stylized 3D with realistic proportions, polished reflective floors, soft shadows and bright retail lighting.
- **LOOK-2 (Must)** Neon accents and a warm sunset sky visible through the glass entrance set the mood.
- **LOOK-3 (Must)** All models, textures, fonts and sounds are original, procedurally generated or licensed for reuse. Record each outside asset's source and license in `ASSETS.md`.
- **LOOK-4 (Should)** Quiet store ambience, footsteps and a register sound, with a mute button. Sound starts muted.

## Character and camera

- **MOVE-1 (Must)** One third-person character with idle, walk, jog and reach animations.
- **MOVE-2 (Must)** The camera follows over the shoulder, orbits with the mouse and never clips through shelves or walls.
- **MOVE-3 (Must)** The character collides with shelves, walls, registers and other characters.
- **MOVE-4 (Must)** The character walks at 1.6 m/s and jogs at 3.5 m/s, whoever is in control.

| Input | Action |
| --- | --- |
| W A S D | Move |
| Shift | Jog |
| Mouse | Orbit camera |
| E | Inspect or interact |
| C | Open cart |
| Tab | Switch between agent and human control |
| Esc | Close panel or release mouse |

## Control modes

- **CTRL-1 (Must)** In **agent mode**, the shopper agent moves the character and the person can still move the camera.
- **CTRL-2 (Must)** In **human mode**, the person moves the character. Agent action calls are rejected with `HUMAN_IN_CONTROL`; read-only calls still work.
- **CTRL-3 (Must)** Taking control stops any agent movement at once. It does not clear the cart.
- **CTRL-4 (Must)** Only the person can switch modes.

## HUD

- **HUD-1 (Must)** A circular minimap shows the aisles, the registers, the character and the current destination.
- **HUD-2 (Must)** A small panel shows the agent's shopping goal, its current action and its last five actions.
- **HUD-3 (Must)** Cart count and subtotal are always visible.
- **HUD-4 (Must)** Looking at a product within 2.5 m highlights it and shows its name and price.
- **HUD-5 (Must)** Inspecting a product opens a panel with a rotating model, specs, rating, stock and price.
- **HUD-6 (Must)** A permanent "Simulation: no real money" label is visible.

## Performance and accessibility

- **PERF-1 (Must)** 60 fps at 1080p on a recent laptop with integrated graphics such as an Apple M1, and never under 30 fps.
- **PERF-2 (Must)** First load takes under 5 seconds from a local server.
- **A11Y-1 (Must)** Panels, cart and approval work by keyboard, and no information depends on color alone.
- **A11Y-2 (Should)** A reduced-motion option turns off camera sway and fast transitions.
