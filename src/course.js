/**
 * Follows an imported route as simulated ride distance advances. Detailed points provide map
 * position; simplified segments provide road slope for the trainer. It listens to the app message
 * bus and switches route rides to slope-simulation mode. This is route playback, not live GPS
 * tracking.
 */

import { print,  xf, exists, first, } from './functions.js';
import { ControlMode, } from './ble/enums.js';
import { DB_EVENTS, MODEL_EVENTS, UI_EVENTS, WATCH_EVENTS } from './state/events.js';

/**
 * Set up one route follower with current distance, map-point and segment positions, then subscribe
 * to workout and ride events.
 */
function Course() {

    const abortController = new AbortController();
    const signal = {signal: abortController.signal};

    xf.sub(DB_EVENTS.field('distance'),     onDistance.bind(this), signal);
    xf.sub(DB_EVENTS.field('workout'),      onWorkout.bind(this), signal);
    xf.sub(WATCH_EVENTS.workoutStart, onWatchStart.bind(this), signal);
    xf.sub(WATCH_EVENTS.start,   onWatchStart.bind(this), signal);
    xf.sub(DB_EVENTS.field('courseIndex'),  onCourseIndex.bind(this), signal);

    let started = false;
    let distance = 0;
    let index = 0;
    let maxIndex = 0;
    let maxPointIndex = 0;
    let courseDistance = 0;
    let r = 0;
    let slope = 0;
    let course;
    let pointIndex = 0;

    let segmentStart = 0;
    let segment = {};

    function isCourse() {
        return exists(course?.points);
    }
    function onCourseIndex(courseIndex) {
        print.log(`:course :index ${courseIndex}`);
        index = courseIndex;
    }
    /**
     * While route playback is active, choose a nearby course point, wrap distance around the route
     * and send a new trainer slope when the current segment ends.
     */
    function onDistance(value) {
        if(!started) return;

        while((pointIndex % maxPointIndex) < course.points.length) {
            if((value % courseDistance) > course.points[pointIndex].distance) {
                pointIndex += 1;
            } else {
                var p0 = course.points[pointIndex-1]?.distance ?? 0;
                var p1 = course.points[pointIndex].distance;

                var p0d = Math.abs(p0 - value);
                var p1d = Math.abs(p1 - value);

                if(p0d < p1d) {
                    xf.dispatch(MODEL_EVENTS.position, {
                        position_lat: course.points[pointIndex-1].position_lat,
                        position_long: course.points[pointIndex-1].position_long,
                    });
                    pointIndex = Math.max(pointIndex - 1, 0);
                } else {
                    xf.dispatch(MODEL_EVENTS.position, {
                        position_lat: course.points[pointIndex].position_lat,
                        position_long: course.points[pointIndex].position_long,
                    });
                }

                break;
            }
        }


        distance = (parseFloat(value) % courseDistance);

        if((distance - segmentStart) >= r || (segmentStart > distance)) {
            const indexNext = (index + 1) % maxIndex;
            xf.dispatch(MODEL_EVENTS.index, indexNext);

            setSegment(indexNext);

            xf.dispatch(UI_EVENTS.slopeTargetSet, slope);
        }
    }
    /**
     * Use a selected workout as a route only when it has course points, then initialize segment
     * bounds and starting altitude.
     */
    function onWorkout(workout) {
        course = workout;

        if(exists(course?.points)) {
            print.log(first(course.points).y);

            setCourse(course);
            setSegment(index);

            xf.dispatch(MODEL_EVENTS.altitude, first(course.points).y);
        }
    }
    /**
     * Start route playback alongside the ride clock only when the selected workout actually
     * contains route points.
     */
    function onWatchStart() {
        if(isCourse()) {
            start();
        }
    }
    /**
     * Initialize a route at its starting distance and announce slope-simulation mode plus the
     * current slope.
     */
    function start() {
        if(distance > 0) return;
        started = true;

        setCourse(course);
        setSegment(index);
        xf.dispatch(UI_EVENTS.slopeTargetSet, slope);
        xf.dispatch(UI_EVENTS.modeSet, ControlMode.sim);
        print.log(`start a course ...`);
    }
    /** Cache the route's point/segment bounds and total distance for subsequent distance updates. */
    function setCourse(course) {
        maxIndex = course.pointsSimplified.length-1;
        maxPointIndex = course.points.length-1;
        courseDistance = course.meta.distance;
    }
    /** Load a simplified segment's distance span, slope and starting position for trainer control. */
    function setSegment(index) {
        segment = indexToSegment(index);
        r = segment.r;
        slope = segment.slope;
        segmentStart = segment.distance ?? distance;
    }
    /**
     * Read the simplified route segment at the given index for trainer control.
     */
    function indexToSegment(index) {
        return course.pointsSimplified[index];
    }

}
