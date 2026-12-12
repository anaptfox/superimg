//! Compile-time proof of public entry ownership.

import { video } from "../index.js";
import { defineInteractive, createInteractivePlayer } from "../index.interactive.js";
import { Player, createDomPlayer } from "../index.player.js";

void createInteractivePlayer;
void Player;
void createDomPlayer;

void video;
void defineInteractive;

// @ts-expect-error core is rasterize/IR, not authoring helpers
import { video as coreVideo } from "@superimg/core";
void coreVideo;

// @ts-expect-error interactive helper is not on the authoring root
import { defineInteractive as rootInteractive } from "../index.js";
void rootInteractive;

// @ts-expect-error framework-neutral interactive entry never exports React
import { InteractivePlayer as runtimeReact } from "../index.interactive.js";
void runtimeReact;
// @ts-expect-error capture belongs to the opt-in browser export entry
import { captureFrame as capture } from "../index.player.js";
void capture;
