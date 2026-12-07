/* Separately versioned replay only. Existing sensor/controller helpers are read-only. */
#define LF_RL_ENV_BUILD 1
#include "../../src/simulator_v2.c"
#include "../../rl/policy.h"
#include "../../rl/trend_policy.h"
#include "../../rl/search_supervisor.h"
#include "plant_bridge.h"
#include "refined_q.h"
#ifndef REFINED_SOURCE_ID
#error build through runner.py so source identity is frozen
#endif
#if defined(__aarch64__) || defined(__arm__)
#define REFINED_ARCH "ARM"
#elif defined(__x86_64__)
#define REFINED_ARCH "x86_64"
#else
#define REFINED_ARCH "other"
#endif
static int parse_number(const char *text,double *value) {
    char *end;errno=0;*value=strtod(text,&end);return !errno&&*text&&!*end&&isfinite(*value);
}
int main(int argc,char **argv) {
    /* imported legacy helper stays compiled but is never a controller fallback. */
    (void)&pilot_step;
    Experiment e={{140,66,55,8,5,300,.12,.012,18,180,240,.02,12,454,0},"straight",4,0,.012,10,0,0};
    refined_plant plant={0};refined_interval interval={0};lf_trend_history history;
    Pose estimate={0,0,0};unsigned tick,rng,aligned=0,stable=0;int j,previous_visible=1,saw_loss=0,success=0;
    double horizon=12;int previous_left=0,previous_right=0;
    for(j=1;j<argc;j++) {
        double value;
        if(j+1>=argc){fprintf(stderr,"missing option value\n");return 2;}
        if(!strcmp(argv[j],"--track")){e.kind=argv[++j];continue;}
        if(!parse_number(argv[j+1],&value)){fprintf(stderr,"invalid finite numeric option\n");return 2;}
        if(!strcmp(argv[j],"--seed")){if(value<0||value>4294967295.||floor(value)!=value)return 2;e.plant.seed=(unsigned)value;}
        else if(!strcmp(argv[j],"--horizon"))horizon=value;
        else if(!strcmp(argv[j],"--gap-mm"))e.plant.gap=value;
        else if(!strcmp(argv[j],"--offset-mm"))e.offset=value;
        else if(!strcmp(argv[j],"--heading-deg"))e.heading=value;
        else if(!strcmp(argv[j],"--motor-bias"))e.bias=value;
        else if(!strcmp(argv[j],"--noise"))e.noise=value;
        else {fprintf(stderr,"unknown replay option\n");return 2;}
        j++;
    }
    if((horizon!=12&&horizon!=60)||e.plant.gap<1||e.plant.gap>5000||fabs(e.offset)>40||fabs(e.heading)>30||fabs(e.bias)>.3||e.noise<0||e.noise>200||floor(e.noise)!=e.noise||(strcmp(e.kind,"straight")&&strcmp(e.kind,"left_curve")&&strcmp(e.kind,"right_curve")&&strcmp(e.kind,"s_curve")))return 2;
    plant.si.y_m=(tape_y(&e,0)+e.offset)/1000.;plant.si.heading_rad=atan(tape_slope(&e,0))+e.heading*3.141592653589793/180.;
    rng=e.plant.seed;lf_trend_reset(&history);
    prefix(stdout,"metadata","refined-v1");
    printf(",\"simulation_version\":4,\"replay_schema\":\"linefollowing_refined_replay_v1\",\"plant_model_id\":\"refined_dynamics_si_v1_uncalibrated\",\"source_manifest_sha256\":\"%s\",\"source\":\"simulation\",\"execution_arch\":\""REFINED_ARCH"\",\"controller\":\"frozen_d50\",\"scorer_backend\":\"portable_c\",\"step_ms\":20,\"horizon_s\":%.0f,\"seed\":%u,\"taskmetric_version\":\"post_gap_aligned_v3\",\"units\":{\"pose\":\"mm\",\"wheel_speeds\":\"mm/s\",\"wheel_travel\":\"mm\",\"heading\":\"rad\",\"time\":\"ms\"},\"integration\":{\"kernel_units\":\"SI\",\"substeps\":8,\"substep_s\":0.0025,\"travel\":\"integrated_first_order_wheels\"},\"vehicle\":{\"calibration\":\"assumed\",\"wheel_track_mm\":140,\"wheel_diameter_mm\":66,\"sensor_forward_mm\":55,\"sensor_pitch_mm\":8,\"sensor_height_mm\":5,\"max_speed_mm_s\":300,\"motor_lag_s\":0.12,\"right_motor_bias\":%.17g,\"left_target_max_mm_s\":300,\"right_target_max_mm_s\":%.17g,\"bias_normalization\":\"S=max(1,1+b); kernelMax=.300*S; effectivePWM=(L/S,R*(1+b)/S)\"},\"track\":{\"kind\":\"%s\",\"tape_mm\":18,\"gap_start_mm\":240,\"gap_mm\":%.17g,\"line_y_mm\":0,\"curve_radius_mm\":900,\"s_amplitude_mm\":70,\"s_wavelength_mm\":900},\"initial_offset_mm\":%.17g,\"initial_heading_deg\":%.17g,\"sensor_noise\":%.0f,\"command_semantics\":\"proposed_at_tick_for_next_interval; terminal_not_applied\",\"benchmark_scope\":\"replay_only_no_refined_model_performance_claim\"}\n",REFINED_SOURCE_ID,horizon,e.plant.seed,e.bias,300*(1+e.bias),e.kind,e.plant.gap,e.offset,e.heading,e.noise);
    prefix(stdout,"policy","refined-v1");printf(",\"policy_id\":\"%s\",\"policy_file_sha256\":\"%s\",\"states\":3780,\"observation_schema\":\"sensor_history_trend7_ring20_v1\",\"algorithm\":\"frozen_tabular_q_learning\",\"q_scale\":1000,\"training_context\":\"unchanged_legacy_model; transfer_untested\"}\n",REFINED_POLICY_ID,REFINED_POLICY_SHA);
    for(tick=0;tick<=(unsigned)lround(horizon/.02);tick++) {
        Pose truth={plant.si.x_m*1000,plant.si.y_m*1000,plant.si.heading_rad};
        int sensors[7],ink[7],left,right,visible,terminal;unsigned i,state,action;double sum=0,weighted=0,ideal=0;
        sample_track(&e,truth,sensors,ink,&rng);
        for(i=0;i<7;i++){sum+=sensors[i];weighted+=(3-(int)i)*8*sensors[i];ideal+=ink[i];}
        visible=sum>300;if(!visible)saw_loss=1;
        if(visible&&fabs(weighted/sum)<=12)aligned++;else aligned=0;
        if(saw_loss&&visible&&fabs(weighted/sum)<=12&&ideal>300&&truth.x>=240+e.plant.gap)stable++;else stable=0;
        success=stable>=108;terminal=success||tick==(unsigned)lround(horizon/.02);
        if(previous_visible&&!visible)event(stdout,"refined-v1",tick,tick*20,"line_lost");
        if(!previous_visible&&visible)event(stdout,"refined-v1",tick,tick*20,"line_found");
        previous_visible=visible;
        state=lf_trend_observe(sensors,&history);action=lf_trend_action(refined_q,state);
        left=lf_search_pwm(155-lf_rl_omega(action)*70,300);right=lf_search_pwm(155+lf_rl_omega(action)*70,300);
        prefix(stdout,"rl_decision","refined-v1");printf(",\"tick\":%u,\"time_ms\":%u,\"owner\":\"frozen_q\",\"state\":%u,\"action\":%u,\"command_applied\":%s,\"omega_rad_s\":%.2f,\"motor_commands\":{\"left\":%d,\"right\":%d},\"q_milli\":[",tick,tick*20,state,action,terminal?"false":"true",lf_rl_omega(action),left,right);
        for(i=0;i<5;i++)printf("%s%d",i?",":"",refined_q[state][i]);
        printf("]}\n");
        prefix(stdout,"tick","refined-v1");printf(",\"tick\":%u,\"time_ms\":%u,\"true_pose\":{\"x_mm\":%.17g,\"y_mm\":%.17g,\"heading_rad\":%.17g},\"estimated_pose\":",tick,tick*20,truth.x,truth.y,truth.h);pose(stdout,estimate);
        printf(",\"sensors\":[");for(i=0;i<7;i++)printf("%s%d",i?",":"",sensors[i]);printf("],\"sensor_positions\":[");
        for(i=0;i<7;i++){double x,y;sensor_world(&e.plant,truth,(int)i,&x,&y);printf("%s{\"x_mm\":%.17g,\"y_mm\":%.17g,\"ideal_reflectance\":%d}",i?",":"",x,y,ink[i]);}
        printf("],\"line_visible\":%s,\"reacquired_ticks\":%u,\"mode\":\"%s\",\"command_applied\":%s,\"motor_commands\":{\"left\":%d,\"right\":%d},\"wheel_speeds\":{\"left\":%.17g,\"right\":%.17g},\"wheel_travel_mm\":{\"left\":%.17g,\"right\":%.17g},\"previous_interval_travel_mm\":{\"left\":%.17g,\"right\":%.17g},\"metric\":{\"saw_loss\":%s,\"aligned_postgap_samples\":%u,\"ideal_sum\":%.0f},\"previous_applied_commands\":{\"left\":%d,\"right\":%d}}\n",visible?"true":"false",aligned,visible?"tracking":"recovering",terminal?"false":"true",left,right,plant.si.left_mps*1000,plant.si.right_mps*1000,plant.left_total_m*1000,plant.right_total_m*1000,interval.left_travel_m*1000,interval.right_travel_m*1000,saw_loss?"true":"false",stable,ideal,previous_left,previous_right);
        if(terminal)break;
        if(!refined_plant_step(&plant,&interval,left,right,e.bias)){fprintf(stderr,"refined dynamics rejected interval; no fallback\n");return 3;}
        move(&estimate,left*.3,right*.3,140,.02);
        lf_trend_record_action(&history,action);previous_left=left;previous_right=right;
    }
    prefix(stdout,"outcome","refined-v1");printf(",\"success\":%s,\"reason\":\"%s\",\"taskmetric_version\":\"post_gap_aligned_v3\",\"plant_model_id\":\"refined_dynamics_si_v1_uncalibrated\",\"terminal_time_s\":%.17g,\"terminal_pre_step_x_mm\":%.17g,\"horizon_s\":%.0f}\n",success?"true":"false",success?"post_gap_confirmed_and_two_seconds_aligned":"horizon",tick*.02,plant.si.x_m*1000,horizon);
    return ferror(stdout)?4:0;
}
