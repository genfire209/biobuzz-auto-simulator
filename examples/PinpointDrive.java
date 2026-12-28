package org.firstinspires.ftc.teamcode.auto;

import com.qualcomm.hardware.gobilda.GoBildaPinpointDriver;
import com.qualcomm.robotcore.eventloop.opmode.Autonomous;
import com.qualcomm.robotcore.eventloop.opmode.LinearOpMode;
import com.qualcomm.robotcore.hardware.DcMotor;
import com.qualcomm.robotcore.util.ElapsedTime;
import com.qualcomm.robotcore.util.Range;

import org.firstinspires.ftc.robotcore.external.navigation.AngleUnit;
import org.firstinspires.ftc.robotcore.external.navigation.DistanceUnit;

// EXAMPLE (no path library): drive to points with the Pinpoint odometry computer.
// x = inches forward from the start, y = inches to the left. The robot keeps its heading.
@Autonomous(name = "Example: Pinpoint leave + park", group = "Examples")
public class PinpointDrive extends LinearOpMode {
    private DcMotor frontLeft, frontRight, backLeft, backRight;
    private GoBildaPinpointDriver odo;

    @Override
    public void runOpMode() {
        frontLeft = hardwareMap.get(DcMotor.class, "front_left_drive");
        frontRight = hardwareMap.get(DcMotor.class, "front_right_drive");
        backLeft = hardwareMap.get(DcMotor.class, "back_left_drive");
        backRight = hardwareMap.get(DcMotor.class, "back_right_drive");
        frontLeft.setDirection(DcMotor.Direction.REVERSE);
        backLeft.setDirection(DcMotor.Direction.REVERSE);
        odo = hardwareMap.get(GoBildaPinpointDriver.class, "pinpoint");
        odo.resetPosAndIMU();

        waitForStart();

        driveTo(12, 0);
        driveTo(12, 26);
        driveTo(99, 26);
        driveTo(99, 44);
    }

    private void driveTo(double x, double y) {
        ElapsedTime timer = new ElapsedTime();
        while (opModeIsActive() && timer.seconds() < 6) {
            odo.update();
            double ex = x - odo.getPosX(DistanceUnit.INCH);
            double ey = y - odo.getPosY(DistanceUnit.INCH);
            double h = odo.getHeading(AngleUnit.RADIANS);
            if (Math.hypot(ex, ey) < 1) break;
            double forward = Range.clip(0.05 * ex, -0.6, 0.6);
            double left = Range.clip(0.07 * ey, -0.6, 0.6);
            drive(forward, -left, 1.2 * h);
            telemetry.addData("Going to", "%.0f, %.0f", x, y);
            telemetry.addData("Still to go", "%.1f in", Math.hypot(ex, ey));
            telemetry.update();
        }
        drive(0, 0, 0);
    }

    private void drive(double forward, double right, double clockwise) {
        frontLeft.setPower(forward + right + clockwise);
        frontRight.setPower(forward - right - clockwise);
        backLeft.setPower(forward - right + clockwise);
        backRight.setPower(forward + right - clockwise);
    }
}
