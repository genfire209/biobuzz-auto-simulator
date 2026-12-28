# BIOBUZZ Auto Simulator

Runs your real FTC autonomous code on a top-down BIOBUZZ field, so you can see where the robot goes before you test it for real.

## Use it

Open `index.html` in a browser. It is one file and works offline.

1. Drop in your `.java` files, choose your TeamCode folder, paste code, or pick an example. It runs right away.
2. Pick red or blue at the top and press **Run again** after a change.
3. Play, pause or scrub through the run. Results shows points, shots, wall hits and crashes.

Your code stays in your browser. Nothing is uploaded.

## Wiring

In the Wiring tab, plug the motors and servos into the Control Hub and Expansion Hub and name them, or press **Fill in from my code**. The code then only finds what is wired, like on the real robot: a wrong name stops it in INIT, and swapped wheels drive wrong. Leave it empty and every name works.

## Start position

An auto only runs from a start the manual allows (TU15, G304): touching a field wall, fully on your own side, not touching a FLOWER and not in a LOADING ZONE. The allowed area is green, dragging snaps to it, and an illegal start pose in the code gives the closest legal one.

## What works

Plain FTC SDK OpModes, goBILDA Pinpoint, Pedro Pathing 2, and Pedro Pathing 3 with Ivy. Road Runner, FTCLib and NextFTC are not supported.

## Sizes

The field is drawn from the official field CAD (am-5850) and the robot from the team CAD. `node test/scale.js` checks every size, and `node test/wiring.js` checks the wiring, and `node test/start.js` checks the start rules.

## What is estimated

Top speed, shots and ball pickups are estimates. Enter your measured speeds in the Robot tab. Motor directions are trusted, so a motor that spins the wrong way on the real robot looks fine here. Always test on the field too.

## Change it

The source is in `src/`. Run `node build.js` to rebuild `index.html`, and `node test/run.js red examples/PedroShootPark.java` to run an auto without the page.
