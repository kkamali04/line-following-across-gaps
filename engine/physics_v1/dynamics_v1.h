#ifndef DYNAMICS_V1_H
#define DYNAMICS_V1_H

typedef struct {
    double x_m, y_m, heading_rad;
    double left_mps, right_mps;
} dynamics_v1_state;

typedef struct {
    double track_m, max_speed_mps, tau_s;
} dynamics_v1_params;

typedef struct {
    double left_pwm, right_pwm;
    double left_target_mps, right_target_mps;
    double left_travel_m, right_travel_m;
} dynamics_v1_output;

/* return 1 on success, 0 on rejection; state and output must not overlap. */
int dynamics_v1_step(dynamics_v1_state *state, dynamics_v1_output *output,
                     const dynamics_v1_params *params, double dt_s,
                     double left_pwm, double right_pwm);
#endif
