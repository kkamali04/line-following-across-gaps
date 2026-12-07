#include "plant_bridge.h"
#include <math.h>
#include <stdint.h>
#include <stddef.h>
static int distinct(const void *a,size_t na,const void *b,size_t nb) {
    uintptr_t x=(uintptr_t)a,y=(uintptr_t)b;
    return x<=y ? y-x>=na : x-y>=nb;
}
static double clipped(int value) { return value>1000?1000:value< -1000?-1000:value; }
int refined_plant_step(refined_plant *state,refined_interval *interval,
                       int left_command,int right_command,double right_bias) {
    refined_plant next;refined_interval result={0};dynamics_v1_params params;
    dynamics_v1_output output;double scale;int i;
    if(!state||!interval||!distinct(state,sizeof(*state),interval,sizeof(*interval))||
       !isfinite(right_bias)||fabs(right_bias)>.3)return 0;
    next=*state;
    if(!isfinite(next.left_total_m)||!isfinite(next.right_total_m))return 0;
    scale=fmax(1.,1.+right_bias);
    params.track_m=.14;params.max_speed_mps=.300*scale;params.tau_s=.12;
    result.effective_left_pwm=clipped(left_command)/scale;
    result.effective_right_pwm=clipped(right_command)*(1.+right_bias)/scale;
    for(i=0;i<REFINED_SUBSTEPS;i++) {
        if(!dynamics_v1_step(&next.si,&output,&params,REFINED_CONTROL_DT_S/REFINED_SUBSTEPS,
                             result.effective_left_pwm,result.effective_right_pwm))return 0;
        result.left_travel_m+=output.left_travel_m;
        result.right_travel_m+=output.right_travel_m;
        result.left_target_mps=output.left_target_mps;
        result.right_target_mps=output.right_target_mps;
    }
    next.left_total_m+=result.left_travel_m;next.right_total_m+=result.right_travel_m;
    if(!isfinite(next.left_total_m)||!isfinite(next.right_total_m)||
       !isfinite(result.left_travel_m)||!isfinite(result.right_travel_m))return 0;
    *state=next;*interval=result;return 1;
}
