/* Shares the actual V2 sensor geometry, track equations and motor dynamics. */
#define LF_RL_ENV_BUILD 1
#include "../src/simulator_v2.c"
#include "policy.h"
typedef struct { Experiment e;Pilot pilot;ControllerConfig cfg;Pose truth;Observation obs;lf_rl_history history;unsigned rng,tick,stable,state;int previous_visible,saw_loss,found,recovering,done,success;double vl,vr,reward; } Env;
static Env env;
static const char *tracks[]={"straight","left_curve","right_curve","s_curve"};
static void observe(void){int ink[7];env.obs.time_ms=env.tick*20;sample_track(&env.e,env.truth,env.obs.sensors,ink,&env.rng);}
unsigned rl_reset(unsigned seed,int track,double gap,double offset,double heading,double bias,int noise){
 Config c={140,66,55,8,5,300,.12,.012,18,180,240,.02,12,454,0};
 memset(&env,0,sizeof env);env.e.plant=c;env.e.kind=tracks[track%4];env.e.plant.gap=gap;env.e.offset=offset;env.e.heading=heading;env.e.bias=bias;env.e.noise=noise;env.e.plant.seed=seed;env.e.plant.bias=bias;
 env.truth.y=tape_y(&env.e,0)+offset;env.truth.h=atan(tape_slope(&env.e,0))+heading*3.141592653589793/180;
 env.cfg.width=c.width;env.cfg.forward=c.forward;env.cfg.pitch=c.pitch;env.cfg.max_speed=c.max_speed;env.cfg.dt=c.dt;env.rng=seed;env.previous_visible=1;
 lf_rl_reset(&env.history);observe();env.state=lf_rl_state(env.obs.sensors,&env.history);return env.state;
}
unsigned rl_step(int action,int model_based){
 Command cmd;double total=0,weighted=0,lateral=0,previous_x=env.truth.x;unsigned i;int visible;double omega;
 int previous_left=env.obs.previous_left,previous_right=env.obs.previous_right;
 if(env.done)return env.state;
 memset(&cmd,0,sizeof cmd);
 for(i=0;i<7;i++){total+=env.obs.sensors[i];weighted+=(3.0-i)*env.cfg.pitch*env.obs.sensors[i];}
 visible=total>300;if(visible)lateral=weighted/total;
 if(model_based){if(pilot_step(&env.pilot,&env.cfg,&env.obs,0,0,lf_score,NULL,&cmd)){env.done=1;return 0;}env.recovering=env.pilot.base.recovering;env.found=env.pilot.base.found;}
 else{
  omega=lf_rl_omega((unsigned)action);cmd.left=(int)lround((155-omega*env.cfg.width/2)*1000/env.cfg.max_speed);cmd.right=(int)lround((155+omega*env.cfg.width/2)*1000/env.cfg.max_speed);
  if(!visible){env.recovering=1;env.found=0;}else if(env.recovering){if(fabs(lateral)<=12)env.found++;else env.found=0;if(env.found>=8)env.recovering=0;}
 }
 if(env.previous_visible&&!visible)env.saw_loss=1;
 env.previous_visible=visible;
 if(env.saw_loss&&!env.recovering&&visible)env.stable++;else env.stable=0;
 if(env.stable>1&&(env.stable-1)*.02>=2){env.success=1;env.done=1;}
 {double alpha=1-exp(-.02/env.e.plant.lag);env.vl+=alpha*(cmd.left*env.cfg.max_speed/1000-env.vl);env.vr+=alpha*(cmd.right*env.cfg.max_speed/1000*(1+env.e.bias)-env.vr);move(&env.truth,env.vl,env.vr,env.cfg.width,.02);}
 env.obs.previous_left=cmd.left;env.obs.previous_right=cmd.right;
 /* Offline reward may inspect training truth. These values never enter policy state. */
 {double error=fabs(env.truth.y-tape_y(&env.e,env.truth.x));double heading_error=fabs(atan2(sin(env.truth.h-atan(tape_slope(&env.e,env.truth.x))),cos(env.truth.h-atan(tape_slope(&env.e,env.truth.x)))));
 env.reward=(env.truth.x-previous_x)*.3-error*.025-heading_error*.35-(visible?0:.08)-(abs(cmd.left-previous_left)+abs(cmd.right-previous_right))*.0005;
 if(error>140)env.reward-=1;
 }
 env.tick++;if(env.tick>=600)env.done=1;if(env.success)env.reward+=60;
 lf_rl_record_action(&env.history,(unsigned)action);observe();env.state=lf_rl_state(env.obs.sensors,&env.history);return env.state;
}
double rl_reward(void){return env.reward;}int rl_done(void){return env.done;}int rl_success(void){return env.success;}unsigned rl_ticks(void){return env.tick;}
int rl_sensor(unsigned i){return i<7?env.obs.sensors[i]:0;}
unsigned rl_greedy(unsigned s){return lf_rl_action(s);}
/* Read-only telemetry. Reading state does not advance sensor-history counters. */
double rl_x(void){return env.truth.x;}double rl_y(void){return env.truth.y;}
double rl_heading(void){return env.truth.h;}
double rl_left_speed(void){return env.vl;}double rl_right_speed(void){return env.vr;}
int rl_left_command(void){return env.obs.previous_left;}int rl_right_command(void){return env.obs.previous_right;}
int rl_found(void){return env.found;}int rl_recovering(void){return env.recovering;}
unsigned rl_state(void){return env.state;}
unsigned rl_environment_version(void){return 2;} /* Reward v2 fixes command-change cost. */
