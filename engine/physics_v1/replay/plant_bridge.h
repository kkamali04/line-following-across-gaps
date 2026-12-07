#ifndef REFINED_PLANT_BRIDGE_H
#define REFINED_PLANT_BRIDGE_H
#include "../dynamics_v1.h"
#define REFINED_CONTROL_DT_S .020
#define REFINED_SUBSTEPS 8
typedef struct {
    dynamics_v1_state si;
    double left_total_m, right_total_m;
} refined_plant;
typedef struct {
    double left_travel_m, right_travel_m;
    double left_target_mps, right_target_mps;
    double effective_left_pwm, effective_right_pwm;
} refined_interval;
/* fixed nominal geometry/lag; atomic rejection; caller objects must not overlap. */
int refined_plant_step(refined_plant *state, refined_interval *interval,
                       int left_command, int right_command, double right_bias);
#endif
