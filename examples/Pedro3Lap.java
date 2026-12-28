package org.firstinspires.ftc.teamcode.auto;

import static com.pedropathing.api.Paths.*;
import static com.pedropathing.ivy.Scheduler.schedule;
import static com.pedropathing.ivy.commands.Commands.*;
import static com.pedropathing.ivy.groups.Groups.sequential;
import static com.pedropathing.ivy.pedro.PedroCommands.follow;

import com.pedropathing.api.PoseFactory;
import com.pedropathing.follower.Follower;
import com.pedropathing.ivy.Scheduler;
import com.pedropathing.math.Pose;
import com.pedropathing.paths.Path;
import com.qualcomm.robotcore.eventloop.opmode.Autonomous;
import com.qualcomm.robotcore.eventloop.opmode.OpMode;

import org.firstinspires.ftc.teamcode.pedro.Constants;

// EXAMPLE (Pedro Pathing 3 with Ivy): drive up the red side, wait, come back, park.
@Autonomous(name = "Example: Pedro 3 paths", group = "Examples")
public class Pedro3Lap extends OpMode {
    private final PoseFactory pose = PoseFactory.degrees();
    private final Pose start = pose.of(33, 7.5, 90);
    private final Pose far = pose.of(30, 122, 90);
    private final Pose park = pose.of(16, 107, 180);
    private Follower follower;

    private Path up() { return line(start, far).tangent(); }
    private Path toPark() { return curve(far, pose.of(30, 107, 0), park).linear(far, park); }

    @Override
    public void init() {
        Scheduler.reset();
        follower = Constants.create(hardwareMap);
        follower.setPose(start);
        follower.update();
    }

    @Override
    public void start() {
        schedule(sequential(follow(follower, up()), waitMs(500), follow(follower, toPark())));
    }

    @Override
    public void loop() {
        follower.update();
        Scheduler.execute();
        telemetry.addData("x", follower.pose().x());
        telemetry.addData("y", follower.pose().y());
        telemetry.addData("heading", Math.toDegrees(follower.pose().heading()));
    }
}
