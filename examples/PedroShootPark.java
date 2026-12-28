package org.firstinspires.ftc.teamcode.auto;

import com.pedropathing.follower.Follower;
import com.pedropathing.geometry.BezierCurve;
import com.pedropathing.geometry.BezierLine;
import com.pedropathing.geometry.Pose;
import com.pedropathing.paths.PathChain;
import com.pedropathing.util.Timer;
import com.qualcomm.robotcore.eventloop.opmode.Autonomous;
import com.qualcomm.robotcore.eventloop.opmode.OpMode;
import com.qualcomm.robotcore.hardware.DcMotorEx;
import com.qualcomm.robotcore.hardware.Servo;

import org.firstinspires.ftc.teamcode.pedroPathing.Constants;

// EXAMPLE (Pedro Pathing 2): shoot the 4 preloads from the audience wall, then park.
@Autonomous(name = "Example: Pedro shoot + park", group = "Examples")
public class PedroShootPark extends OpMode {
    private final Pose startPose = new Pose(59.25, 7.5, Math.toRadians(90));
    private final Pose shootPose = new Pose(59.25, 18, Math.toRadians(90));
    private final Pose parkPose = new Pose(15, 107, Math.toRadians(90));

    private Follower follower;
    private Timer stateTimer;
    private DcMotorEx shooter, intake;
    private Servo gate;
    private PathChain toShoot, toPark;
    private int state = 0;

    @Override
    public void init() {
        shooter = hardwareMap.get(DcMotorEx.class, "shooter");
        intake = hardwareMap.get(DcMotorEx.class, "intake");
        gate = hardwareMap.get(Servo.class, "gate");
        gate.setPosition(0.2);   // closed

        stateTimer = new Timer();
        follower = Constants.createFollower(hardwareMap);
        follower.setStartingPose(startPose);

        toShoot = follower.pathBuilder()
                .addPath(new BezierLine(startPose, shootPose))
                .setConstantHeadingInterpolation(startPose.getHeading())
                .build();
        toPark = follower.pathBuilder()
                .addPath(new BezierCurve(shootPose, new Pose(33, 22), new Pose(33, 60)))
                .setConstantHeadingInterpolation(shootPose.getHeading())
                .addPath(new BezierCurve(new Pose(33, 60), new Pose(33, 107), parkPose))
                .setConstantHeadingInterpolation(parkPose.getHeading())
                .build();
    }

    @Override
    public void start() {
        shooter.setPower(0.8);
        follower.followPath(toShoot, true);
        setState(1);
    }

    @Override
    public void loop() {
        follower.update();
        switch (state) {
            case 1:   // at the shooting spot and the flywheel is up to speed
                if (!follower.isBusy() && stateTimer.getElapsedTimeSeconds() > 1.5) {
                    gate.setPosition(0.7);   // open
                    intake.setPower(1);
                    setState(2);
                }
                break;
            case 2:   // time for all 4 balls
                if (stateTimer.getElapsedTimeSeconds() > 2.0) {
                    shooter.setPower(0);
                    intake.setPower(0);
                    follower.followPath(toPark, true);
                    setState(3);
                }
                break;
            case 3:
                if (!follower.isBusy()) setState(4);
                break;
        }
        telemetry.addData("State", state);
        telemetry.addData("Position", "%.1f, %.1f", follower.getPose().getX(), follower.getPose().getY());
        telemetry.addData("Heading", "%.0f deg", Math.toDegrees(follower.getPose().getHeading()));
    }

    private void setState(int s) {
        state = s;
        stateTimer.resetTimer();
    }
}
