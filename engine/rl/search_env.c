/* Experimental V3: frozen V2 plant, new evaluator and optional programmed search. */
#define LF_RL_ENV_BUILD 1
#include "../src/simulator_v2.c"
#include "policy.h"
#include "trend_policy.h"
#include "search_supervisor.h"
#ifndef V3_POLICY_METADATA_JSON
#define V3_POLICY_METADATA_JSON "\"algorithm\":\"unreported_direct_c_build\",\"training_episodes\":null,\"variant\":null,\"q_semantics\":null,\"observation_schema\":null"
#endif
#if defined(__arm__) || defined(__aarch64__)
#define V3_ARCH "ARM"
#elif defined(__x86_64__)
#define V3_ARCH "x86_64"
#else
#define V3_ARCH "other"
#endif
#ifdef LF_SEARCH_Q_HEADER
#include LF_SEARCH_Q_HEADER
#else
#define V3_Q_STATES 360
#ifndef V3_BUILTIN_POLICY_SHA
#define V3_BUILTIN_POLICY_SHA "unreported_direct_c_build"
#endif
#define V3_POLICY_SHA V3_BUILTIN_POLICY_SHA
#define V3_POLICY_ID "frozen_builtin_360"
#define v3_q lf_rl_q
#endif

typedef struct {
 unsigned aligned,stable,false_visible,false_confirmations;int success,saw_loss;
 double terminal_pre_step_x;
} v3_metric;
/* Truth is evaluator-only. Pre-gap recovery does not terminate or count stable. */
static void v3_evaluate(v3_metric *m,const Experiment *e,Pose p,const int sensors[7],const int ink[7]){
 double sum=0,weighted=0,ideal=0;int i,aligned;
 for(i=0;i<7;i++){sum+=sensors[i];weighted+=(3-i)*e->plant.pitch*sensors[i];ideal+=ink[i];}
 if(sum<=300)m->saw_loss=1;
 if(sum>300&&ideal<=300)m->false_visible++;
 aligned=sum>300&&fabs(weighted/sum)<=12;
 m->aligned=aligned?m->aligned+1:0;
 if(m->aligned==8&&ideal<=300)m->false_confirmations++;
 if(m->saw_loss&&aligned&&ideal>300&&p.x>=e->plant.start+e->plant.gap){
  m->stable++;if(m->stable>=8&&((m->stable-8)*e->plant.dt)>=2-1e-9){m->success=1;m->terminal_pre_step_x=p.x;}
 }else m->stable=0;
}
#ifndef LF_SEARCH_NO_MAIN
static unsigned v3_greedy(unsigned state){unsigned a,b=2;for(a=0;a<5;a++)if(v3_q[state][a]>v3_q[state][b])b=a;return b;}
static unsigned v3_nearest_action(int left,int right,const ControllerConfig *c){unsigned a,b=2;double w=(right-left)*c->max_speed/1000/c->width,d=100;for(a=0;a<5;a++){double v=fabs(w-lf_rl_omega(a));if(v<d){d=v;b=a;}}return b;}
int main(int argc,char **argv){
 Experiment e={{140,66,55,8,5,300,.12,.012,18,180,240,.02,12,454,0},"straight",4,0,.012,10,0,0};
 const char *controller="q",*id="experimental-v3";double horizon=12;int j,ink[7],l=0,r=0,previous_visible=1;unsigned tick,rng;
 Pose truth={0,0,0};Pilot pilot;ControllerConfig cfg={140,55,8,300,.02};Observation obs;lf_rl_history base;lf_trend_history trend;
 lf_search_state search;lf_search_config sc=lf_search_defaults();v3_metric metric={0};double vl=0,vr=0,true_abs=0,truth_segment_turn=0;unsigned state=0,action=2,loss_tick=0,truth_circles=0,truth_direction_changes=0;int loss_active=0,truth_direction=0;
 memset(&pilot,0,sizeof pilot);memset(&obs,0,sizeof obs);lf_rl_reset(&base);lf_trend_reset(&trend);lf_search_reset(&search);
 for(j=1;j<argc;j++){
  if(j+1>=argc){fprintf(stderr,"missing argument\n");return 2;}
  if(!strcmp(argv[j],"--controller"))controller=argv[++j];
  else if(!strcmp(argv[j],"--horizon"))horizon=strtod(argv[++j],NULL);
  else if(!strcmp(argv[j],"--seed"))e.plant.seed=(unsigned)strtoul(argv[++j],NULL,10);
  else if(!strcmp(argv[j],"--gap-mm"))e.plant.gap=strtod(argv[++j],NULL);
  else if(!strcmp(argv[j],"--track"))e.kind=argv[++j];
  else if(!strcmp(argv[j],"--offset-mm"))e.offset=strtod(argv[++j],NULL);
  else if(!strcmp(argv[j],"--heading-deg"))e.heading=strtod(argv[++j],NULL);
  else if(!strcmp(argv[j],"--motor-bias"))e.bias=strtod(argv[++j],NULL);
  else if(!strcmp(argv[j],"--noise"))e.noise=strtod(argv[++j],NULL);
  else{fprintf(stderr,"unknown option\n");return 2;}
 }
 if((strcmp(controller,"q")&&strcmp(controller,"programmed")&&strcmp(controller,"search"))||!isfinite(horizon)||horizon<=0||horizon>120||!isfinite(e.plant.gap)||e.plant.gap<1||e.plant.gap>5000||!isfinite(e.noise)||e.noise<0||e.noise>200||floor(e.noise)!=e.noise||!isfinite(e.offset)||fabs(e.offset)>40||!isfinite(e.heading)||fabs(e.heading)>30||!isfinite(e.bias)||fabs(e.bias)>.3||(strcmp(e.kind,"straight")&&strcmp(e.kind,"left_curve")&&strcmp(e.kind,"right_curve")&&strcmp(e.kind,"s_curve"))){fprintf(stderr,"invalid V3 configuration\n");return 2;}
 if(fabs(horizon/.02-round(horizon/.02))>1e-6){fprintf(stderr,"horizon must be a multiple of 20 ms\n");return 2;}
 truth.y=tape_y(&e,0)+e.offset;truth.h=atan(tape_slope(&e,0))+e.heading*3.141592653589793/180;rng=e.plant.seed;
 prefix(stdout,"metadata",id);printf(",\"simulation_version\":3,\"source\":\"simulation\",\"execution_arch\":\""V3_ARCH"\",\"scorer_backend\":\"portable_c\",\"step_ms\":20,\"seed\":%u,\"controller\":\"%s\",\"horizon_s\":%.6f,\"taskmetric_version\":\"post_gap_aligned_v3\",\"vehicle\":{\"calibration\":\"assumed\",\"wheel_track_mm\":140,\"wheel_diameter_mm\":66,\"sensor_forward_mm\":55,\"sensor_pitch_mm\":8,\"sensor_height_mm\":5,\"max_speed_mm_s\":300,\"motor_lag_s\":0.12,\"right_motor_bias\":%.6f},\"track\":{\"kind\":\"%s\",\"tape_mm\":18,\"gap_start_mm\":240,\"gap_mm\":%.6f,\"curve_radius_mm\":900,\"s_amplitude_mm\":70,\"s_wavelength_mm\":900},\"initial_offset_mm\":%.6f,\"initial_heading_deg\":%.6f,\"sensor_noise\":%.0f}\n",e.plant.seed,controller,horizon,e.bias,e.kind,e.plant.gap,e.offset,e.heading,e.noise);
 prefix(stdout,"policy",id);printf(",\"policy_id\":\"%s\",\"policy_file_sha256\":\"%s\",\"states\":%d,%s,\"search_is_programmed\":true,\"horizon_s\":%.6f,\"search_bounds\":{\"seconds\":45,\"modeled_travel_mm\":7000,\"circles\":4,\"advance_mm\":200,\"yaw_rad_s\":0.85}}\n",V3_POLICY_ID,V3_POLICY_SHA,V3_Q_STATES,V3_POLICY_METADATA_JSON,horizon);
 for(tick=0;tick<= (unsigned)lround(horizon/.02);tick++){
  Command cmd;lf_search_observation so;lf_search_output out;double total=0,weighted=0;unsigned i;int visible;
  obs.time_ms=tick*20;sample_track(&e,truth,obs.sensors,ink,&rng);
  for(i=0;i<7;i++){total+=obs.sensors[i];weighted+=(3-(int)i)*8*obs.sensors[i];}visible=total>300;
  if(!visible&&!loss_active){loss_active=1;loss_tick=tick;}if(visible)loss_active=0;
  if(previous_visible&&!visible)event(stdout,id,tick,tick*20,"line_lost");
  if(!previous_visible&&visible)event(stdout,id,tick,tick*20,"line_found");
  previous_visible=visible;
  state=V3_Q_STATES==3780?lf_trend_observe(obs.sensors,&trend):lf_rl_state(obs.sensors,&base);action=v3_greedy(state);
  memset(&cmd,0,sizeof cmd);cmd.left=lf_search_pwm(155-lf_rl_omega(action)*70,300);cmd.right=lf_search_pwm(155+lf_rl_omega(action)*70,300);
  so.time_ms=tick*20;memcpy(so.sensors,obs.sensors,sizeof so.sensors);so.applied_left=l;so.applied_right=r;
  out=lf_search_step(&search,&sc,&so);
  if(!strcmp(controller,"programmed")){if(pilot_step(&pilot,&cfg,&obs,0,0,lf_score,NULL,&cmd))return 3;}
  else if(!strcmp(controller,"search")&&out.owns){cmd.left=out.left;cmd.right=out.right;}
  if(!strcmp(controller,"q")||(!strcmp(controller,"search")&&!out.owns)){
   prefix(stdout,"rl_decision",id);printf(",\"tick\":%u,\"time_ms\":%u,\"owner\":\"frozen_q\",\"state\":%u,\"action\":%u,\"omega_rad_s\":%.3f,\"motor_commands\":{\"left\":%d,\"right\":%d},\"q_milli\":[",tick,tick*20,state,action,lf_rl_omega(action),cmd.left,cmd.right);
   for(i=0;i<5;i++)printf("%s%d",i?",":"",v3_q[state][i]);
   printf("]");if(V3_Q_STATES==3780){unsigned ss=state/7,previous=ss%5;ss/=5;printf(",\"trend\":{\"bin\":%u,\"age\":%u,\"previous_action\":%u,\"entry_turn7\":%u}",ss/6,ss%6,previous,state%7);}printf("}\n");
  }else if(!strcmp(controller,"search")){
   const char *reasons[]={"none","time_bound","travel_bound","circle_bound","invalid_clock","invalid_configuration"};
   prefix(stdout,"search_decision",id);printf(",\"tick\":%u,\"time_ms\":%u,\"owner\":\"programmed_search\",\"owns_command\":true,\"reason\":\"%s\",\"search_phase\":%u,\"phase_direction\":%d,\"estimated_circle_count\":%u,\"estimated_net_turn_rad\":%.9f,\"motor_commands\":{\"left\":%d,\"right\":%d}}\n",tick,tick*20,search.phase==LF_SEARCH_STOP?reasons[search.stop_reason]:search.phase==LF_SEARCH_CIRCLE?"blind_circle":"bounded_advance",search.phase,search.direction,search.circles,search.net_turn,cmd.left,cmd.right);
  }else if(cmd.decision)decision(stdout,id,tick,tick*20,&cmd,0,0);
  v3_evaluate(&metric,&e,truth,obs.sensors,ink);
  prefix(stdout,"tick",id);printf(",\"tick\":%u,\"time_ms\":%u,\"true_pose\":",tick,tick*20);pose(stdout,truth);printf(",\"estimated_pose\":");{Pose ep={search.x,search.y,search.heading};pose(stdout,ep);}
  printf(",\"sensors\":[");for(i=0;i<7;i++)printf("%s%d",i?",":"",obs.sensors[i]);
  printf("],\"sensor_positions\":[");for(i=0;i<7;i++){double x,y;sensor_world(&e.plant,truth,i,&x,&y);printf("%s{\"x_mm\":%.6f,\"y_mm\":%.6f,\"ideal_reflectance\":%d}",i?",":"",x,y,ink[i]);}
  printf("],\"line_visible\":%s,\"reacquired_ticks\":%u,\"mode\":\"%s\",\"motor_commands\":{\"left\":%d,\"right\":%d},\"wheel_speeds\":{\"left\":%.8f,\"right\":%.8f},\"v3\":{\"q_state\":%u,\"q_proposed_action\":%u,\"search_enabled\":%s,\"search_owns_command\":%s,\"search_phase\":%u,\"phase_direction\":%d,\"stop_reason\":%u,\"estimated_heading_unwrapped_rad\":%.9f,\"estimated_net_turn_rad\":%.9f,\"estimated_absolute_turn_rad\":%.9f,\"estimated_circle_count\":%u,\"modeled_travel_mm\":%.6f,\"truth_net_turn_rad\":%.9f,\"truth_absolute_turn_rad\":%.9f,\"truth_net_revolutions\":%.9f,\"lost_time_s\":%.3f,\"aligned_postgap_samples\":%u,\"false_visible_samples\":%u,\"false_confirmations\":%u,\"centroid_mm\":%.6f}}\n",visible?"true":"false",metric.aligned,visible?"tracking":"recovering",cmd.left,cmd.right,vl,vr,state,action,!strcmp(controller,"search")?"true":"false",!strcmp(controller,"search")&&out.owns?"true":"false",search.phase,search.direction,search.stop_reason,search.heading,search.net_turn,search.absolute_turn,search.circles,search.travel,truth.h-(atan(tape_slope(&e,0))+e.heading*3.141592653589793/180),true_abs,(truth.h-(atan(tape_slope(&e,0))+e.heading*3.141592653589793/180))/6.283185307179586,loss_active?(tick-loss_tick)*.02:0,metric.stable,metric.false_visible,metric.false_confirmations,total?weighted/total:0);
  {int ideal=0;for(i=0;i<7;i++)ideal+=ink[i];prefix(stdout,"v3_diagnostics",id);printf(",\"tick\":%u,\"terminal_pre_step_x_mm\":%.8f,\"gap_crossed\":%s,\"ideal_tape_present\":%s,\"aligned_streak\":%u,\"aligned_postgap_streak\":%u,\"truth_circle_count_total\":%u,\"truth_direction_changes_total\":%u,\"truth_turn_direction\":%d,\"done_reason\":\"%s\"}\n",tick,truth.x,truth.x>=e.plant.start+e.plant.gap?"true":"false",ideal>300?"true":"false",metric.aligned,metric.stable,truth_circles,truth_direction_changes,truth_direction,metric.success?"qualified_success":tick*.02>=horizon?"horizon":"running");}
  if(metric.success||tick*.02>=horizon)break;
  l=cmd.left;r=cmd.right;lf_rl_record_action(&base,v3_nearest_action(l,r,&cfg));lf_trend_record_action(&trend,v3_nearest_action(l,r,&cfg));
  {double a=1-exp(-.02/.12),oldh=truth.h,delta;int direction;vl+=a*(l*.3-vl);vr+=a*(r*.3*(1+e.bias)-vr);move(&truth,vl,vr,140,.02);delta=truth.h-oldh;true_abs+=fabs(delta);direction=delta>1e-8?1:delta< -1e-8?-1:0;
   if(direction){if(direction!=truth_direction){if(truth_direction)truth_direction_changes++;truth_direction=direction;truth_segment_turn=0;}truth_segment_turn+=fabs(delta);while(truth_segment_turn>=6.283185307179586){truth_circles++;truth_segment_turn-=6.283185307179586;}}
  }
  obs.previous_left=l;obs.previous_right=r;
 }
 prefix(stdout,"outcome",id);printf(",\"success\":%s,\"reason\":\"%s\",\"taskmetric_version\":\"post_gap_aligned_v3\",\"terminal_pre_step_x_mm\":%.8f,\"terminal_time_s\":%.6f,\"horizon_s\":%.6f}\n",metric.success?"true":"false",metric.success?"post_gap_confirmed_and_two_seconds_aligned":"horizon",truth.x,tick*.02,horizon);return 0;
}
#endif
